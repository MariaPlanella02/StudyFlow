import cors from "cors";
import express from "express";
import { pool } from "./db";
import {
  corregirRespostaOberta,
  extraureTemes,
  generarQestionari,
  generarQuestionariAdaptat,
  generarResum,
} from "./gemini";

import bcrypt from "bcrypt";
import connectPgSimple from "connect-pg-simple";
import dotenv from "dotenv";
import session from "express-session";

dotenv.config();

const PgSession = connectPgSimple(session);

if (!process.env.SESSION_SECRET) {
  throw new Error("Falta SESSION_SECRET en el archivo .env");
}

const app = express();

app.use(
  cors({
    origin: "http://localhost:5173",
    credentials: true,
  }),
);

app.use(express.json());

app.use(
  session({
    store: new PgSession({
      pool,
      createTableIfMissing: true,
    }),
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: false,
      sameSite: "lax",
      maxAge: 24 * 60 * 60 * 1000,
    },
  }),
);

app.post("/api/registre", async (req, res) => {
  try {
    const { nom, email, contrasenya } = req.body;

    if (
      typeof nom !== "string" ||
      typeof email !== "string" ||
      typeof contrasenya !== "string" ||
      !nom.trim() ||
      !email.trim() ||
      contrasenya.length < 12 ||
      Buffer.byteLength(contrasenya, "utf8") > 72
    ) {
      return res.status(400).json({
        error:
          "Introdueix dades vàlides i una contrasenya d'almenys 12 caràcters.",
      });
    }

    const emailNormalitzat = email.trim().toLowerCase();

    const hash = await bcrypt.hash(contrasenya, 12);

    const resultat = await pool.query(
      `INSERT INTO usuari (nom, email, contrasenya_hash)
       VALUES ($1, $2, $3)
       RETURNING id, nom, email`,
      [nom.trim(), emailNormalitzat, hash],
    );

    return res.status(201).json({
      missatge: "Usuari registrat correctament",
      usuari: resultat.rows[0],
    });
  } catch (error: any) {
    if (error.code === "23505") {
      return res.status(409).json({
        error: "Aquest correu ja està registrat",
      });
    }

    console.error(error);

    return res.status(500).json({
      error: "Error registrant l'usuari",
    });
  }
});

app.post("/api/login", async (req, res) => {
  try {
    const { email, contrasenya } = req.body;

    if (typeof email !== "string" || typeof contrasenya !== "string") {
      return res.status(400).json({
        error: "Dades incorrectes",
      });
    }

    const resultat = await pool.query(
      `SELECT id, nom, email, contrasenya_hash
       FROM usuari
       WHERE email = $1`,
      [email.trim().toLowerCase()],
    );

    const usuari = resultat.rows[0];

    if (
      !usuari ||
      !(await bcrypt.compare(contrasenya, usuari.contrasenya_hash))
    ) {
      return res.status(401).json({
        error: "Credencials incorrectes",
      });
    }

    req.session.regenerate((error) => {
      if (error) {
        return res.status(500).json({
          error: "Error iniciant la sessió",
        });
      }

      req.session.usuariId = usuari.id;

      req.session.save((error) => {
        if (error) {
          return res.status(500).json({
            error: "Error guardant la sessió",
          });
        }

        return res.json({
          missatge: "Sessió iniciada",
          usuari: {
            id: usuari.id,
            nom: usuari.nom,
            email: usuari.email,
          },
        });
      });
    });
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      error: "Error iniciant sessió",
    });
  }
});

app.get("/api/usuari", async (req, res) => {
  if (!req.session.usuariId) {
    return res.status(401).json({
      error: "No autenticat",
    });
  }

  const resultat = await pool.query(
    "SELECT id, nom, email FROM usuari WHERE id = $1",
    [req.session.usuariId],
  );

  if (!resultat.rows[0]) {
    return res.status(401).json({
      error: "Usuari no trobat",
    });
  }

  return res.json(resultat.rows[0]);
});

app.post("/api/logout", (req, res) => {
  req.session.destroy((error) => {
    if (error) {
      return res.status(500).json({
        error: "Error tancant sessió",
      });
    }

    res.clearCookie("connect.sid");

    return res.json({
      missatge: "Sessió tancada",
    });
  });
});

app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    missatge: "Backend StudyFlow actiu",
  });
});

app.post("/api/material", async (req, res) => {
  const usuariId = req.session.usuariId;

  if (!usuariId) {
    return res.status(401).json({
      error: "Cal iniciar sessió per guardar material",
    });
  }

  const { material } = req.body;

  if (!material || !material.trim()) {
    return res.status(400).json({
      error: "No s’ha rebut material",
    });
  }

  try {
    // Guardar material
    const resultat = await pool.query(
      `
      INSERT INTO material_estudi (
        contingut,
        usuari_id
      )
      VALUES ($1, $2)
      RETURNING *
      `,
      [material, usuariId],
    );

    const materialId = resultat.rows[0].id;

    // Generar resum
    const resum = await generarResum(material);

    // Guardar resum
    await pool.query(
      `
      UPDATE material_estudi
      SET resum = $1
      WHERE id = $2
      `,
      [resum, materialId],
    );

    // Extreure temes
    const temesJson = await extraureTemes(material);

    const temes = JSON.parse(temesJson);

    for (const tema of temes.temes) {
      await pool.query(
        `
        INSERT INTO tema (
          material_id,
          nom
        )
        VALUES (
          $1,
          $2
        )
        `,
        [materialId, tema],
      );
    }

    // Generar qüestionari
    const quiz = await generarQestionari(material, temes.temes);

    const preguntes = JSON.parse(quiz);

    // Guardar qüestionari
    const questionariResult = await pool.query(
      `
        INSERT INTO questionari (
          material_id,
          nom,
          adaptat
        )
        VALUES (
          $1,
          $2,
          $3
        )
        RETURNING id
        `,
      [materialId, "Qüestionari inicial", false],
    );

    const questionariId = questionariResult.rows[0].id;

    // Guardar preguntes
    for (const pregunta of preguntes.preguntes) {
      if (!pregunta.correcta) {
        console.log("Pregunta sense resposta correcta:", pregunta);

        continue;
      }

      await pool.query(
        `
        INSERT INTO pregunta (
          material_id,
          questionari_id,
          tema,
          tipus,
          pregunta,
          opcio_a,
          opcio_b,
          opcio_c,
          opcio_d,
          resposta_correcta
        )
        VALUES (
          $1,$2,$3,$4,$5,$6,$7,$8,$9,$10
        )
        `,
        [
          materialId,
          questionariId,
          pregunta.tema,
          pregunta.tipus,
          pregunta.pregunta,
          pregunta.a || null,
          pregunta.b || null,
          pregunta.c || null,
          pregunta.d || null,
          pregunta.correcta,
        ],
      );
    }

    return res.json({
      missatge: "Material processat correctament",
      resum,
      temes,
      preguntesGenerades: preguntes.preguntes.length,
      dades: resultat.rows[0],
    });
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      error: "Error en processar el material",
    });
  }
});

app.get("/api/material", async (req, res) => {
  const usuariId = req.session.usuariId;

  if (!usuariId) {
    return res.status(401).json({
      error: "Cal iniciar sessió",
    });
  }

  try {
    const resultat = await pool.query(
      `
      SELECT
        id,
        contingut,
        resum,
        data_creacio
      FROM material_estudi
      WHERE usuari_id = $1
      ORDER BY data_creacio DESC
      `,
      [usuariId],
    );

    return res.json(resultat.rows);
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      error: "Error recuperant materials",
    });
  }
});

app.get("/api/resums", async (req, res) => {
  const usuariId = req.session.usuariId;

  if (!usuariId) {
    return res.status(401).json({
      error: "Cal iniciar sessió",
    });
  }

  try {
    const resultat = await pool.query(
      `
      SELECT
        id,
        resum,
        data_creacio
      FROM material_estudi
      WHERE usuari_id = $1
        AND resum IS NOT NULL
      ORDER BY data_creacio DESC
      `,
      [usuariId],
    );

    return res.json(resultat.rows);
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      error: "Error carregant resums",
    });
  }
});

app.get("/api/preguntes/:materialId", async (req, res) => {
  const usuariId = req.session.usuariId;

  if (!usuariId) {
    return res.status(401).json({
      error: "Cal iniciar sessió",
    });
  }

  try {
    const { materialId } = req.params;

    const resultat = await pool.query(
      `
      SELECT
        p.*,
        q.nom AS nom_questionari,
        q.adaptat
      FROM pregunta p
      INNER JOIN questionari q
        ON q.id = p.questionari_id
      INNER JOIN material_estudi m
        ON m.id = p.material_id
      WHERE p.material_id = $1
        AND m.usuari_id = $2
        AND q.material_id = m.id
      ORDER BY q.id, p.id
      `,
      [materialId, usuariId],
    );

    return res.json(resultat.rows);
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      error: "Error carregant preguntes",
    });
  }
});

app.post("/api/resposta", async (req, res) => {
  const usuariId = req.session.usuariId;

  if (!usuariId) {
    return res.status(401).json({
      error: "Cal iniciar sessió",
    });
  }

  try {
    const { preguntaId, respostaUsuari, correcta, puntuacio, feedback } =
      req.body;

    if (
      !Number.isInteger(preguntaId) ||
      typeof respostaUsuari !== "string" ||
      typeof correcta !== "boolean"
    ) {
      return res.status(400).json({
        error: "Dades de resposta incorrectes",
      });
    }

    const resultat = await pool.query(
      `
      INSERT INTO resposta (
        pregunta_id,
        resposta_usuari,
        correcta,
        puntuacio,
        feedback
      )
      SELECT
        p.id,
        $2,
        $3,
        $4,
        $5
      FROM pregunta p
      INNER JOIN material_estudi m
        ON m.id = p.material_id
      WHERE p.id = $1
        AND m.usuari_id = $6
      RETURNING id
      `,
      [
        preguntaId,
        respostaUsuari,
        correcta,
        puntuacio ?? null,
        feedback ?? null,
        usuariId,
      ],
    );

    if (resultat.rows.length === 0) {
      return res.status(404).json({
        error: "Pregunta no trobada",
      });
    }

    return res.json({
      missatge: "Resposta guardada",
    });
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      error: "Error guardant resposta",
    });
  }
});

app.get("/api/resposta/:preguntaId", async (req, res) => {
  const usuariId = req.session.usuariId;

  if (!usuariId) {
    return res.status(401).json({
      error: "Cal iniciar sessió",
    });
  }

  try {
    const { preguntaId } = req.params;

    const resultat = await pool.query(
      `
      SELECT r.*
      FROM resposta r
      INNER JOIN pregunta p
        ON p.id = r.pregunta_id
      INNER JOIN material_estudi m
        ON m.id = p.material_id
      WHERE r.pregunta_id = $1
        AND m.usuari_id = $2
      ORDER BY r.id DESC
      LIMIT 1
      `,
      [preguntaId, usuariId],
    );

    return res.json(resultat.rows[0] || null);
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      error: "Error recuperant resposta",
    });
  }
});

app.post("/api/corregir-oberta", async (req, res) => {
  const usuariId = req.session.usuariId;

  if (!usuariId) {
    return res.status(401).json({
      error: "Cal iniciar sessió",
    });
  }

  try {
    const { preguntaId, respostaUsuari } = req.body;

    if (
      !Number.isInteger(preguntaId) ||
      typeof respostaUsuari !== "string" ||
      !respostaUsuari.trim()
    ) {
      return res.status(400).json({
        error: "Dades incorrectes",
      });
    }

    const resultat = await pool.query(
      `
      SELECT
        p.pregunta,
        p.resposta_correcta
      FROM pregunta p
      INNER JOIN material_estudi m
        ON m.id = p.material_id
      WHERE p.id = $1
        AND m.usuari_id = $2
        AND p.tipus = 'oberta'
      `,
      [preguntaId, usuariId],
    );

    if (resultat.rows.length === 0) {
      return res.status(404).json({
        error: "Pregunta no trobada",
      });
    }

    const pregunta = resultat.rows[0];

    const correccio = await corregirRespostaOberta(
      pregunta.pregunta,
      pregunta.resposta_correcta,
      respostaUsuari,
    );

    const jsonNet = correccio
      .replace(/```json/g, "")
      .replace(/```/g, "")
      .trim();

    return res.json(JSON.parse(jsonNet));
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      error: "Error corregint resposta",
    });
  }
});

app.get("/api/analisi/:materialId", async (req, res) => {
  const usuariId = req.session.usuariId;

  if (!usuariId) {
    return res.status(401).json({
      error: "Cal iniciar sessió",
    });
  }

  try {
    const { materialId } = req.params;

    const materialResult = await pool.query(
      `
      SELECT id
      FROM material_estudi
      WHERE id = $1
        AND usuari_id = $2
      `,
      [materialId, usuariId],
    );

    if (materialResult.rows.length === 0) {
      return res.status(404).json({
        error: "Material no trobat",
      });
    }

    const resultat = await pool.query(
      `
      SELECT
        p.tema AS tema,
        COUNT(*) AS total,
        SUM(
          CASE
            WHEN r.correcta = false THEN 1
            ELSE 0
          END
        ) AS errors,
        ROUND(
          100.0 * SUM(
            CASE
              WHEN r.correcta = false THEN 1
              ELSE 0
            END
          ) / COUNT(*),
          2
        ) AS percentatge_error
      FROM resposta r
      INNER JOIN pregunta p
        ON p.id = r.pregunta_id
      INNER JOIN material_estudi m
        ON m.id = p.material_id
      WHERE p.material_id = $1
        AND m.usuari_id = $2
      GROUP BY p.tema
      ORDER BY percentatge_error DESC
      `,
      [materialId, usuariId],
    );

    return res.json(resultat.rows);
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      error: "Error analitzant resultats",
    });
  }
});

app.get("/api/progres/:materialId", async (req, res) => {
  const usuariId = req.session.usuariId;

  if (!usuariId) {
    return res.status(401).json({
      error: "Cal iniciar sessió",
    });
  }

  try {
    const { materialId } = req.params;

    const resultat = await pool.query(
      `
      SELECT
        COUNT(DISTINCT p.id)::integer AS total,
        COUNT(DISTINCT r.pregunta_id)::integer AS respostes
      FROM pregunta p
      INNER JOIN material_estudi m
        ON m.id = p.material_id
      LEFT JOIN resposta r
        ON r.pregunta_id = p.id
      WHERE p.material_id = $1
        AND m.usuari_id = $2
      `,
      [materialId, usuariId],
    );

    const { total, respostes } = resultat.rows[0];

    return res.json({
      total,
      respostes,
      completat: total > 0 && total === respostes,
    });
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      error: "Error obtenint progrés",
    });
  }
});
app.post("/api/questionari-adaptat/:materialId", async (req, res) => {
  const usuariId = req.session.usuariId;

  if (!usuariId) {
    return res.status(401).json({
      error: "Cal iniciar sessió",
    });
  }

  try {
    const { materialId } = req.params;

    const materialResult = await pool.query(
      `
      SELECT contingut
      FROM material_estudi
      WHERE id = $1
        AND usuari_id = $2
      `,
      [materialId, usuariId],
    );

    if (materialResult.rows.length === 0) {
      return res.status(404).json({
        error: "Material no trobat",
      });
    }

    const material = materialResult.rows[0].contingut;

    const analisiResult = await pool.query(
      `
      SELECT
        p.tema,
        COUNT(*) AS total,
        SUM(
          CASE
            WHEN r.correcta = false THEN 1
            ELSE 0
          END
        ) AS errors
      FROM resposta r
      INNER JOIN pregunta p
        ON p.id = r.pregunta_id
      INNER JOIN material_estudi m
        ON m.id = p.material_id
      WHERE p.material_id = $1
        AND m.usuari_id = $2
      GROUP BY p.tema
      HAVING SUM(
        CASE
          WHEN r.correcta = false THEN 1
          ELSE 0
        END
      ) > 0
      ORDER BY errors DESC, total DESC
      LIMIT 3
      `,
      [materialId, usuariId],
    );

    const temesDebils = analisiResult.rows.map((fila) => fila.tema);

    if (temesDebils.length === 0) {
      return res.status(400).json({
        error:
          "No hi ha suficients respostes per generar un qüestionari adaptat",
      });
    }

    const quiz = await generarQuestionariAdaptat(material, temesDebils);

    const preguntes = JSON.parse(quiz);

    const questionariResult = await pool.query(
      `
          INSERT INTO questionari (
            material_id,
            nom,
            adaptat
          )
          VALUES (
            $1,
            $2,
            $3
          )
          RETURNING id
          `,
      [materialId, "Qüestionari adaptat", true],
    );

    const questionariId = questionariResult.rows[0].id;

    for (const pregunta of preguntes.preguntes) {
      if (!pregunta.correcta) {
        console.log("Pregunta sense resposta correcta:", pregunta);

        continue;
      }

      await pool.query(
        `
          INSERT INTO pregunta (
            material_id,
            questionari_id,
            tema,
            tipus,
            pregunta,
            opcio_a,
            opcio_b,
            opcio_c,
            opcio_d,
            resposta_correcta
          )
          VALUES (
            $1,$2,$3,$4,$5,$6,$7,$8,$9,$10
          )
          `,
        [
          materialId,
          questionariId,
          pregunta.tema,
          pregunta.tipus,
          pregunta.pregunta,
          pregunta.a || null,
          pregunta.b || null,
          pregunta.c || null,
          pregunta.d || null,
          pregunta.correcta,
        ],
      );
    }

    res.json({
      missatge: "Qüestionari adaptat generat correctament",
      temesDebils,
      preguntesGenerades: preguntes.preguntes.length,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: "Error generant qüestionari adaptat",
    });
  }
});

const PORT = 3000;

app.listen(PORT, () => {
  console.log(`Servidor executant-se a http://localhost:${PORT}`);
});
