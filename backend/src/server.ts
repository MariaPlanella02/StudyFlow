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

const esProduccio = process.env.NODE_ENV === "production";

if (esProduccio) {
  app.set("trust proxy", 1);
}

const origensPermesos = [
  "http://localhost:5173",
  process.env.FRONTEND_URL,
].filter((url): url is string => Boolean(url));

app.use(
  cors({
    origin: origensPermesos,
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
      secure: esProduccio,
      sameSite: esProduccio ? "none" : "lax",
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

    const titolInicial = `Resum ${materialId}`;

    await pool.query(
      `
      UPDATE material_estudi
      SET titol = $1
      WHERE id = $2
        AND usuari_id = $3
      `,
      [titolInicial, materialId, usuariId],
    );

    const resum = await generarResum(material);

    await pool.query(
      `
      UPDATE material_estudi
      SET resum = $1
      WHERE id = $2
      `,
      [resum, materialId],
    );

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

    const quiz = await generarQestionari(material, temes.temes);

    const preguntes = JSON.parse(quiz);

    const llista = preguntes.preguntes;

    if (
      !Array.isArray(llista) ||
      llista.length !== 5 ||
      llista.filter((p: any) => p.tipus === "test").length !== 3 ||
      llista.filter((p: any) => p.tipus === "oberta").length !== 2 ||
      !llista.every(
        (p: any) =>
          typeof p.tema === "string" &&
          temes.temes.includes(p.tema) &&
          typeof p.pregunta === "string" &&
          p.pregunta.trim() !== "" &&
          typeof p.correcta === "string" &&
          p.correcta.trim() !== "" &&
          (p.tipus === "oberta" ||
            (["A", "B", "C", "D"].includes(p.correcta.trim().toUpperCase()) &&
              ["a", "b", "c", "d"].every(
                (opcio) =>
                  typeof p[opcio] === "string" && p[opcio].trim() !== "",
              ))),
      )
    ) {
      throw new Error(
        "Gemini no ha generat les 5 preguntes amb tots els camps obligatoris",
      );
    }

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
      dades: {
        ...resultat.rows[0],
        titol: titolInicial,
      },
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
        m.id,
        m.titol,
        m.resum,
        m.data_creacio,
        COALESCE(
          (
            SELECT json_agg(t.nom ORDER BY t.id)
            FROM tema t
            WHERE t.material_id = m.id
          ),
          '[]'::json
        ) AS temes
      FROM material_estudi m
      WHERE m.usuari_id = $1
        AND m.resum IS NOT NULL
      ORDER BY m.data_creacio DESC
      `,
      [usuariId],
    );

    return res.json(resultat.rows);
  } catch (error) {
    console.error("Error carregant resums:", error);

    return res.status(500).json({
      error: "Error carregant resums",
    });
  }
});

// Modificar el contenido de un resumen
app.patch("/api/resums/:id/contingut", async (req, res) => {
  const usuariId = req.session.usuariId;
  const resumId = Number(req.params.id);
  const { contingut } = req.body;

  if (!usuariId) {
    return res.status(401).json({
      error: "Cal iniciar sessió",
    });
  }

  if (!Number.isInteger(resumId) || resumId <= 0) {
    return res.status(400).json({
      error: "Identificador de resum no vàlid",
    });
  }

  if (
    typeof contingut !== "string" ||
    !contingut.trim() ||
    contingut.length > 100000
  ) {
    return res.status(400).json({
      error: "El contingut del resum no és vàlid",
    });
  }

  try {
    const resultat = await pool.query(
      `
      UPDATE material_estudi
      SET resum = $1
      WHERE id = $2
        AND usuari_id = $3
        AND resum IS NOT NULL
      RETURNING id, titol, resum
      `,
      [contingut, resumId, usuariId],
    );

    if (resultat.rows.length === 0) {
      return res.status(404).json({
        error: "Resum no trobat",
      });
    }

    return res.json({
      missatge: "Resum actualitzat correctament",
      resum: resultat.rows[0],
    });
  } catch (error) {
    console.error("Error actualitzant el resum:", error);

    return res.status(500).json({
      error: "No s'ha pogut actualitzar el resum",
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
        p.id,
        p.material_id,
        p.questionari_id,
        p.tema,
        p.tipus,
        p.pregunta,
        p.opcio_a,
        p.opcio_b,
        p.opcio_c,
        p.opcio_d,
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
    const { preguntaId, respostaUsuari } = req.body;

    if (
      !Number.isInteger(preguntaId) ||
      typeof respostaUsuari !== "string" ||
      !respostaUsuari.trim() ||
      respostaUsuari.length > 10000
    ) {
      return res.status(400).json({
        error: "Dades de resposta incorrectes",
      });
    }

    const resultat = await pool.query(
      `
      SELECT
        p.id,
        p.tipus,
        p.pregunta,
        p.resposta_correcta
      FROM pregunta p
      INNER JOIN material_estudi m
        ON m.id = p.material_id
      WHERE p.id = $1
        AND m.usuari_id = $2
      `,
      [preguntaId, usuariId],
    );

    if (resultat.rows.length === 0) {
      return res.status(404).json({
        error: "Pregunta no trobada",
      });
    }

    const pregunta = resultat.rows[0];

    const existent = await pool.query(
      `
      SELECT id
      FROM resposta
      WHERE pregunta_id = $1
      LIMIT 1
      `,
      [preguntaId],
    );

    if (existent.rows.length > 0) {
      return res.status(409).json({
        error: "Aquesta pregunta ja ha estat resposta",
      });
    }

    let correcta: boolean;
    let puntuacio: number | null = null;
    let feedback: string | null = null;
    let respostaFinal = respostaUsuari.trim();

    if (pregunta.tipus === "test") {
      respostaFinal = respostaFinal.toUpperCase();

      if (!["A", "B", "C", "D"].includes(respostaFinal)) {
        return res.status(400).json({
          error: "Opció de resposta no vàlida",
        });
      }

      correcta =
        respostaFinal === pregunta.resposta_correcta.trim().toUpperCase();

      feedback = correcta
        ? "Resposta correcta"
        : `Resposta incorrecta. Resposta correcta: ${pregunta.resposta_correcta}`;
    } else if (pregunta.tipus === "oberta") {
      const resultatGemini = await corregirRespostaOberta(
        pregunta.pregunta,
        pregunta.resposta_correcta,
        respostaFinal,
      );

      const jsonNet = resultatGemini
        .replace(/```json/g, "")
        .replace(/```/g, "")
        .trim();

      const correccio = JSON.parse(jsonNet);

      if (
        typeof correccio.correcta !== "boolean" ||
        !Number.isInteger(correccio.puntuacio) ||
        correccio.puntuacio < 0 ||
        correccio.puntuacio > 10 ||
        typeof correccio.feedback !== "string"
      ) {
        throw new Error("Correcció de Gemini no vàlida");
      }

      correcta = correccio.correcta;
      puntuacio = correccio.puntuacio;
      feedback = correccio.feedback;
    } else {
      return res.status(400).json({
        error: "Tipus de pregunta desconegut",
      });
    }

    const respostaGuardada = await pool.query(
      `
      INSERT INTO resposta (
        pregunta_id,
        resposta_usuari,
        correcta,
        puntuacio,
        feedback
      )
      VALUES ($1, $2, $3, $4, $5)
      RETURNING id
      `,
      [preguntaId, respostaFinal, correcta, puntuacio, feedback],
    );

    return res.json({
      missatge: "Resposta corregida i guardada",
      id: respostaGuardada.rows[0].id,
      correcta,
      puntuacio,
      feedback,
      resposta_correcta:
        pregunta.tipus === "test" ? pregunta.resposta_correcta : undefined,
    });
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      error: "Error corregint o guardant resposta",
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
      SELECT
        r.*,
        p.resposta_correcta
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

    // Comprovar que el qüestionari inicial està completat
    const progresResult = await pool.query(
      `
      SELECT
        COUNT(DISTINCT p.id)::int AS total,
        COUNT(DISTINCT r.pregunta_id)::int AS completades
      FROM pregunta p
      INNER JOIN questionari q
        ON q.id = p.questionari_id
      INNER JOIN material_estudi m
        ON m.id = q.material_id
      LEFT JOIN resposta r
        ON r.pregunta_id = p.id
      WHERE q.material_id = $1
        AND q.adaptat = false
        AND m.usuari_id = $2
      `,
      [materialId, usuariId],
    );

    const { total, completades } = progresResult.rows[0];

    if (total !== 5 || completades !== total) {
      return res.status(400).json({
        error: `Cal completar les 5 preguntes inicials. Progrés: ${completades}/${total}`,
      });
    }

    // Obtenir el qüestionari inicial del material
    const inicialResult = await pool.query(
      `
      SELECT id
      FROM questionari
      WHERE material_id = $1
        AND adaptat = false
      ORDER BY data_creacio DESC, id DESC
      LIMIT 1
      `,
      [materialId],
    );

    if (inicialResult.rows.length === 0) {
      return res.status(404).json({
        error: "No s'ha trobat el qüestionari inicial",
      });
    }

    const questionariOrigenId = inicialResult.rows[0].id;

    // Comprovar si ja existeix un qüestionari adaptat
    const adaptatResult = await pool.query(
      `
      SELECT id
      FROM questionari
      WHERE material_id = $1
        AND adaptat = true
      LIMIT 1
      `,
      [materialId],
    );

    if (adaptatResult.rows.length > 0) {
      return res.status(409).json({
        error: "Ja existeix un qüestionari adaptat per a aquest material",
        questionariId: adaptatResult.rows[0].id,
      });
    }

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

    const quiz = await generarQuestionariAdaptat(material, temesDebils);

    const preguntes = JSON.parse(quiz);

    const questionariResult = await pool.query(
      `
      INSERT INTO questionari (
        material_id,
        nom,
        adaptat,
        questionari_origen_id
      )
      VALUES ($1, $2, $3, $4)
      RETURNING id
      `,
      [materialId, "Qüestionari adaptat", true, questionariOrigenId],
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

    return res.json({
      missatge: "Qüestionari adaptat generat correctament",
      questionariId,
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

app.get("/api/questionaris", async (req, res) => {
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
        q.id,
        q.material_id,
        q.nom,
        q.adaptat,
        q.questionari_origen_id,
        q.data_creacio,
        m.titol AS titol_material,
        COUNT(p.id)::integer AS total_preguntes
      FROM questionari q
      INNER JOIN material_estudi m
        ON m.id = q.material_id
      LEFT JOIN pregunta p
        ON p.questionari_id = q.id
      WHERE m.usuari_id = $1
      GROUP BY
        q.id,
        q.material_id,
        q.nom,
        q.adaptat,
        q.questionari_origen_id,
        q.data_creacio,
        m.titol,
        m.id
      ORDER BY q.data_creacio DESC, q.id DESC
      `,
      [usuariId],
    );

    return res.json(resultat.rows);
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      error: "Error carregant qüestionaris",
    });
  }
});

// Modificar el nom d'un qüestionari
app.patch("/api/questionaris/:id/nom", async (req, res) => {
  const usuariId = req.session.usuariId;
  const questionariId = Number(req.params.id);
  const { nom } = req.body;

  if (!usuariId) {
    return res.status(401).json({
      error: "Cal iniciar sessió",
    });
  }

  if (!Number.isInteger(questionariId) || questionariId <= 0) {
    return res.status(400).json({
      error: "Identificador de qüestionari no vàlid",
    });
  }

  if (typeof nom !== "string" || !nom.trim() || nom.trim().length > 255) {
    return res.status(400).json({
      error: "El nom ha de tenir entre 1 i 255 caràcters",
    });
  }

  try {
    const resultat = await pool.query(
      `
      UPDATE questionari q
      SET nom = $1
      FROM material_estudi m
      WHERE q.id = $2
        AND q.material_id = m.id
        AND m.usuari_id = $3
      RETURNING q.id, q.nom
      `,
      [nom.trim(), questionariId, usuariId],
    );

    if (resultat.rows.length === 0) {
      return res.status(404).json({
        error: "Qüestionari no trobat",
      });
    }

    return res.json({
      missatge: "Nom actualitzat correctament",
      questionari: resultat.rows[0],
    });
  } catch (error) {
    console.error("Error actualitzant el nom:", error);

    return res.status(500).json({
      error: "No s'ha pogut actualitzar el nom",
    });
  }
});

app.patch("/api/material/:materialId/titol", async (req, res) => {
  const usuariId = req.session.usuariId;

  if (!usuariId) {
    return res.status(401).json({
      error: "Cal iniciar sessió",
    });
  }

  try {
    const materialId = Number(req.params.materialId);
    const { titol } = req.body;

    if (
      !Number.isInteger(materialId) ||
      materialId <= 0 ||
      typeof titol !== "string" ||
      !titol.trim() ||
      titol.trim().length > 255
    ) {
      return res.status(400).json({
        error: "Introdueix un títol vàlid de màxim 255 caràcters",
      });
    }

    const resultat = await pool.query(
      `
      UPDATE material_estudi
      SET titol = $1
      WHERE id = $2
        AND usuari_id = $3
      RETURNING id, titol
      `,
      [titol.trim(), materialId, usuariId],
    );

    if (resultat.rows.length === 0) {
      return res.status(404).json({
        error: "Material no trobat",
      });
    }

    return res.json({
      missatge: "Títol actualitzat correctament",
      material: resultat.rows[0],
    });
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      error: "Error actualitzant el títol",
    });
  }
});

// Eliminar un qüestionari i les seves respostes
app.delete("/api/questionaris/:id", async (req, res) => {
  const usuariId = req.session.usuariId;
  const questionariId = Number(req.params.id);

  if (!usuariId) {
    return res.status(401).json({
      error: "Cal iniciar sessió",
    });
  }

  if (!Number.isInteger(questionariId) || questionariId <= 0) {
    return res.status(400).json({
      error: "Identificador de qüestionari no vàlid",
    });
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Comprovar que el qüestionari pertany a l'usuari
    const questionariResult = await client.query(
      `
      SELECT q.id
      FROM questionari q
      INNER JOIN material_estudi m
        ON m.id = q.material_id
      WHERE q.id = $1
        AND m.usuari_id = $2
      FOR UPDATE OF q
      `,
      [questionariId, usuariId],
    );

    if (questionariResult.rows.length === 0) {
      await client.query("ROLLBACK");

      return res.status(404).json({
        error: "Qüestionari no trobat",
      });
    }

    // Eliminar les respostes de les preguntes
    await client.query(
      `
      DELETE FROM resposta
      WHERE pregunta_id IN (
        SELECT id
        FROM pregunta
        WHERE questionari_id = $1
      )
      `,
      [questionariId],
    );

    // Eliminar les preguntes
    await client.query(
      `
      DELETE FROM pregunta
      WHERE questionari_id = $1
      `,
      [questionariId],
    );

    // Eliminar només el qüestionari seleccionat
    await client.query(
      `
      DELETE FROM questionari
      WHERE id = $1
      `,
      [questionariId],
    );

    await client.query("COMMIT");

    return res.json({
      missatge: "Qüestionari eliminat correctament",
    });
  } catch (error) {
    await client.query("ROLLBACK");

    console.error("Error eliminant qüestionari:", error);

    return res.status(500).json({
      error: "No s'ha pogut eliminar el qüestionari",
    });
  } finally {
    client.release();
  }
});

app.delete("/api/material/:materialId", async (req, res) => {
  const usuariId = req.session.usuariId;
  const materialId = Number(req.params.materialId);

  if (!usuariId) {
    return res.status(401).json({
      error: "Cal iniciar sessió",
    });
  }

  if (!Number.isInteger(materialId) || materialId <= 0) {
    return res.status(400).json({
      error: "Identificador de material no vàlid",
    });
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const materialResult = await client.query(
      `
      SELECT id
      FROM material_estudi
      WHERE id = $1 AND usuari_id = $2
      FOR UPDATE
      `,
      [materialId, usuariId],
    );

    if (materialResult.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({
        error: "Material no trobat",
      });
    }

    await client.query(
      `
      DELETE FROM resposta
      WHERE pregunta_id IN (
        SELECT id FROM pregunta WHERE material_id = $1
      )
      `,
      [materialId],
    );

    await client.query("DELETE FROM pregunta WHERE material_id = $1", [
      materialId,
    ]);

    await client.query("DELETE FROM questionari WHERE material_id = $1", [
      materialId,
    ]);

    await client.query("DELETE FROM tema WHERE material_id = $1", [materialId]);

    await client.query(
      `
      DELETE FROM material_estudi
      WHERE id = $1 AND usuari_id = $2
      `,
      [materialId, usuariId],
    );

    await client.query("COMMIT");

    return res.json({
      missatge: "Material i dades associades eliminats correctament",
    });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error(error);

    return res.status(500).json({
      error: "Error eliminant el material",
    });
  } finally {
    client.release();
  }
});

app.get("/api/estadistiques", async (req, res) => {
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
        (
          SELECT COUNT(*)::integer
          FROM material_estudi
          WHERE usuari_id = $1
        ) AS "totalMaterials",

        (
          SELECT COUNT(*)::integer
          FROM questionari q
          INNER JOIN material_estudi m
            ON m.id = q.material_id
          WHERE m.usuari_id = $1
        ) AS "totalQuestionaris",

        (
          SELECT COUNT(*)::integer
          FROM resposta r
          INNER JOIN pregunta p
            ON p.id = r.pregunta_id
          INNER JOIN material_estudi m
            ON m.id = p.material_id
          WHERE m.usuari_id = $1
        ) AS "preguntesRespostes",

        (
          SELECT COALESCE(
            ROUND(
              100.0 * COUNT(*) FILTER (
                WHERE r.correcta = true
              ) / NULLIF(COUNT(*), 0),
              2
            ),
            0
          )
          FROM resposta r
          INNER JOIN pregunta p
            ON p.id = r.pregunta_id
          INNER JOIN material_estudi m
            ON m.id = p.material_id
          WHERE m.usuari_id = $1
        ) AS "percentatgeEncerts"
      `,
      [usuariId],
    );

    const evolucioResult = await pool.query(
      `
      SELECT
        q.id AS "questionariId",
        COALESCE(m.titol, 'Resum ' || m.id::text)
          AS "material",
        CASE
          WHEN q.adaptat THEN 'Adaptat'
          ELSE 'Inicial'
        END AS "tipus",
        COUNT(r.id)::integer AS "respostes",
        ROUND(
          AVG(
            CASE
              WHEN p.tipus = 'test' THEN
                CASE
                  WHEN r.correcta = true THEN 100.0
                  ELSE 0.0
                END

              WHEN p.tipus = 'oberta' THEN
                r.puntuacio * 10.0

              ELSE NULL
            END
          ),
          2
        ) AS "percentatgePuntuacio"
      FROM questionari q
      INNER JOIN material_estudi m
        ON m.id = q.material_id
      INNER JOIN pregunta p
        ON p.questionari_id = q.id
      LEFT JOIN resposta r
        ON r.pregunta_id = p.id
      WHERE m.usuari_id = $1
      GROUP BY
        q.id,
        q.adaptat,
        q.data_creacio,
        m.id,
        m.titol
      HAVING COUNT(r.id) > 0
      ORDER BY q.data_creacio ASC, q.id ASC
      `,
      [usuariId],
    );

    const reforcResult = await pool.query(
      `
      SELECT
        p.tema AS "tema",
        COUNT(r.id)::integer AS "totalRespostes",
        COUNT(*) FILTER (
          WHERE r.correcta = false
        )::integer AS "errors"
      FROM resposta r
      INNER JOIN pregunta p
        ON p.id = r.pregunta_id
      INNER JOIN material_estudi m
        ON m.id = p.material_id
      WHERE m.usuari_id = $1
      GROUP BY p.tema
      HAVING COUNT(*) FILTER (
        WHERE r.correcta = false
      ) > 0
      ORDER BY "errors" DESC, "tema" ASC
      `,
      [usuariId],
    );

    return res.json({
      resumGeneral: resultat.rows[0],
      evolucio: evolucioResult.rows,
      temesReforc: reforcResult.rows,
    });
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      error: "Error obtenint estadístiques",
    });
  }
});

const PORT = Number(process.env.PORT) || 3000;

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Servidor executant-se al port ${PORT}`);
});
