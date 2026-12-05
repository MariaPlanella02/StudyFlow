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

const app = express();

app.use(cors());
app.use(express.json());

app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    missatge: "Backend StudyFlow actiu",
  });
});

app.post("/api/material", async (req, res) => {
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
      INSERT INTO material_estudi (contingut)
      VALUES ($1)
      RETURNING *
      `,
      [material],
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

app.get("/api/material", async (_req, res) => {
  try {
    const resultat = await pool.query(`
      SELECT *
      FROM material_estudi
      ORDER BY data_creacio DESC
    `);

    return res.json(resultat.rows);
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      error: "Error recuperant dades",
    });
  }
});

app.get("/api/resums", async (_req, res) => {
  try {
    const resultat = await pool.query(`
      SELECT
        id,
        resum,
        data_creacio
      FROM material_estudi
      WHERE resum IS NOT NULL
      ORDER BY data_creacio DESC
    `);

    return res.json(resultat.rows);
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      error: "Error carregant resums",
    });
  }
});

app.get("/api/preguntes/:materialId", async (req, res) => {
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
      WHERE p.material_id = $1
      ORDER BY q.id, p.id
      `,
      [materialId],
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
  try {
    const { preguntaId, respostaUsuari, correcta, puntuacio, feedback } =
      req.body;

    await pool.query(
      `
      INSERT INTO resposta (
        pregunta_id,
        resposta_usuari,
        correcta,
        puntuacio,
        feedback
      )
      VALUES (
        $1,$2,$3,$4,$5
      )
      `,
      [preguntaId, respostaUsuari, correcta, puntuacio, feedback],
    );

    res.json({
      missatge: "Resposta guardada",
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: "Error guardant resposta",
    });
  }
});

app.get("/api/resposta/:preguntaId", async (req, res) => {
  try {
    const { preguntaId } = req.params;

    const resultat = await pool.query(
      `
      SELECT *
      FROM resposta
      WHERE pregunta_id = $1
      ORDER BY id DESC
      LIMIT 1
      `,
      [preguntaId],
    );

    res.json(resultat.rows[0] || null);
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: "Error",
    });
  }
});

app.post("/api/corregir-oberta", async (req, res) => {
  try {
    const { pregunta, respostaModel, respostaUsuari } = req.body;

    const resultat = await corregirRespostaOberta(
      pregunta,
      respostaModel,
      respostaUsuari,
    );

    const jsonNet = resultat
      .replace(/```json/g, "")
      .replace(/```/g, "")
      .trim();

    res.json(JSON.parse(jsonNet));
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: "Error corregint resposta",
    });
  }
});

app.get("/api/analisi/:materialId", async (req, res) => {
  try {
    const { materialId } = req.params;

    const resultat = await pool.query(
      `
        SELECT
      t.nom AS tema,
      COUNT(*) total,
      SUM(
          CASE
              WHEN r.correcta = false
              THEN 1
              ELSE 0
          END
      ) errors,
      ROUND(
        (
          SUM(
            CASE
              WHEN r.correcta = false
              THEN 1
              ELSE 0
            END
          )::numeric
          /
          COUNT(*)
        ) * 100,
        2
      ) AS percentatge_error
  FROM resposta r
  INNER JOIN pregunta p
  ON p.id = r.pregunta_id
  INNER JOIN tema t
  ON t.nom = p.tema
  AND t.material_id = p.material_id
  WHERE p.material_id = $1
  GROUP BY t.nom
  ORDER BY percentatge_error DESC;
      `,
      [materialId],
    );

    res.json(resultat.rows);
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: "Error analitzant resultats",
    });
  }
});

app.get("/api/progres/:materialId", async (req, res) => {
  try {
    const { materialId } = req.params;

    const total = await pool.query(
      `
      SELECT COUNT(*) AS total
      FROM pregunta
      WHERE material_id = $1
      `,
      [materialId],
    );

    const respostes = await pool.query(
      `
      SELECT COUNT(*) AS respostes
      FROM resposta r
      INNER JOIN pregunta p
      ON p.id = r.pregunta_id
      WHERE p.material_id = $1
      `,
      [materialId],
    );

    res.json({
      total: Number(total.rows[0].total),
      respostes: Number(respostes.rows[0].respostes),
      completat:
        Number(total.rows[0].total) === Number(respostes.rows[0].respostes),
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: "Error obtenint progrés",
    });
  }
});

app.post("/api/questionari-adaptat/:materialId", async (req, res) => {
  try {
    const { materialId } = req.params;

    const materialResult = await pool.query(
      `
          SELECT contingut
          FROM material_estudi
          WHERE id = $1
          `,
      [materialId],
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
                WHEN r.correcta = false
                THEN 1
                ELSE 0
              END
            ) AS errors
          FROM resposta r
          INNER JOIN pregunta p
            ON p.id = r.pregunta_id
          WHERE p.material_id = $1
          GROUP BY p.tema
          ORDER BY
            errors DESC,
            total DESC
          LIMIT 3
          `,
      [materialId],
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
