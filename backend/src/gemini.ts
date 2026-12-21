import { GoogleGenerativeAI } from "@google/generative-ai";
import dotenv from "dotenv";

dotenv.config();

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY as string);

async function generarAmbReintents(
  model: ReturnType<typeof genAI.getGenerativeModel>,
  prompt: string,
): Promise<string> {
  const maxIntents = 3;

  for (let intent = 1; intent <= maxIntents; intent++) {
    try {
      const resultat = await model.generateContent(prompt);
      return resultat.response.text();
    } catch (error: unknown) {
      const status = (error as { status?: number })?.status;

      if (status !== 503 || intent === maxIntents) {
        throw error;
      }

      const espera = 1000 * Math.pow(2, intent - 1);

      console.warn(
        `Gemini no disponible (503). Reintent ${intent}/${maxIntents - 1} en ${espera} ms.`,
      );

      await new Promise<void>((resolve) => {
        setTimeout(resolve, espera);
      });
    }
  }

  throw new Error("No s'ha pogut obtenir resposta de Gemini.");
}

export async function generarResum(material: string): Promise<string> {
  try {
    const model = genAI.getGenerativeModel({
      model: "gemini-3.5-flash-lite",
    });

    const prompt = `
Ets un assistent educatiu.

Genera un resum clar, estructurat i fàcil d'estudiar
del següent material.

Material:
${material}
`;

    const result = await model.generateContent(prompt);

    const response = await result.response;

    return response.text();
  } catch (error) {
    console.error("Error generant resum amb Gemini:", error);

    throw new Error("No s'ha pogut generar el resum.");
  }
}

export async function generarQestionari(
  material: string,
  temes: string[],
): Promise<string> {
  const model = genAI.getGenerativeModel({
    model: "gemini-3.5-flash-lite",
  });

  const prompt = `
    Genera exactament:

    - 3 preguntes tipus test
    - 2 preguntes obertes

    IMPORTANT:

    NOMÉS pots utilitzar aquests temes:

    ${temes.map((tema) => `- ${tema}`).join("\n")}

    NO inventis temes nous.
    NO reformulis temes.
    NO utilitzis sinònims.

    IMPORTANT:

    RETORNA ÚNICAMENT JSON VÀLID.

    NO retornis text.
    NO retornis explicacions.
    NO retornis markdown.
    NO retornis \`\`\`json.

    La resposta ha de ser EXACTAMENT un objecte JSON.

    NO retornis un array.

    FORMAT OBLIGATORI:

    {
      "preguntes": [
        {
          "tema": "Desenvolupament Front-end",
          "tipus": "test",
          "pregunta": "...",
          "a": "...",
          "b": "...",
          "c": "...",
          "d": "...",
          "correcta": "A"
        },
        {
          "tema": "Base de dades",
          "tipus": "oberta",
          "pregunta": "...",
          "correcta": "..."
        }
      ]
    }

    Per a preguntes test:

    - Utilitza obligatòriament:
      "a"
      "b"
      "c"
      "d"

    NO utilitzis:

    - opcions
    - opcions[]
    - resposta_correcta

    Per a preguntes test la resposta correcta ha de ser:

    "A"
    "B"
    "C"
    o
    "D"

    Material:

    ${material}
    `;

  const result = await model.generateContent(prompt);

  return result.response.text();
}

export async function corregirRespostaOberta(
  pregunta: string,
  respostaModel: string,
  respostaUsuari: string,
) {
  const model = genAI.getGenerativeModel({
    model: "gemini-3.5-flash-lite",
  });

  const prompt = `
Actua com a professor.

Pregunta:
${pregunta}

Resposta esperada:
${respostaModel}

Resposta de l'estudiant:
${respostaUsuari}

Avalua la resposta.

Retorna únicament JSON vàlid:

{
  "correcta": true,
  "puntuacio": 8,
  "feedback": "La resposta és correcta però falta profunditat."
}
`;

  const result = await model.generateContent(prompt);

  return result.response.text();
}

export async function extraureTemes(material: string): Promise<string> {
  const model = genAI.getGenerativeModel({
    model: "gemini-3.5-flash-lite",
  });

  const prompt = `
Analitza el material d'estudi.

Extreu entre 5 i 10 temes principals.

IMPORTANT:

- Els temes han de ser conceptes rellevants.
- Els temes han de ser reutilitzables per generar preguntes.
- No generis temes duplicats.
- No utilitzis temes genèrics com:
  "Teoria", "Apunts", "Estudi", "Tema 1".
- Utilitza noms breus i consistents.

Retorna ÚNICAMENT JSON vàlid.

Format:

{
  "temes": [
    "Tema 1",
    "Tema 2",
    "Tema 3"
  ]
}

Material:

${material}
`;

  const result = await model.generateContent(prompt);

  return result.response.text();
}

export async function generarQuestionariAdaptat(
  material: string,
  temesDebils: string[],
): Promise<string> {
  const model = genAI.getGenerativeModel({
    model: "gemini-3.5-flash-lite",
  });

  const prompt = `
Actua com un professor expert.

Genera un qüestionari de reforç.

TEMES PRIORITARIS:

${temesDebils.map((t) => `- ${t}`).join("\n")}

IMPORTANT:

- Centra aproximadament el 80% de les preguntes en aquests temes.
- Les preguntes han de ser diferents de les anteriors.
- Utilitza únicament els temes indicats quan sigui possible.

Genera exactament:

- 3 preguntes tipus test
- 2 preguntes obertes

IMPORTANT:

RETORNA ÚNICAMENT JSON VÀLID.

NO retornis text.
NO retornis explicacions.
NO retornis markdown.
NO retornis \`\`\`json.

FORMAT OBLIGATORI:

{
  "preguntes": [
    {
      "tema": "Base de dades",
      "tipus": "test",
      "pregunta": "...",
      "a": "...",
      "b": "...",
      "c": "...",
      "d": "...",
      "correcta": "A"
    },
    {
      "tema": "Desenvolupament Back-end",
      "tipus": "oberta",
      "pregunta": "...",
      "correcta": "Resposta model completa"
    }
  ]
}

IMPORTANT:

Per a preguntes obertes:

- El camp "correcta" és OBLIGATORI.
- El camp "correcta" ha de contenir la resposta model.
- No deixis mai el camp "correcta" buit.

Material:

${material}
`;

  return await generarAmbReintents(model, prompt);
}
