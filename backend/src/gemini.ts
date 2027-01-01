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
      model: "gemini-3.1-flash-lite",
    });

    const prompt = `
    Ets un assistent educatiu.

    Genera un resum clar, estructurat i fàcil d'estudiar
    del següent material.

    Material:
    ${material}
    `;

    return await generarAmbReintents(model, prompt);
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
Ets un assistent educatiu especialitzat en la creació
de qüestionaris per a estudiants universitaris.

OBJECTIU:
Generar un qüestionari basat exclusivament en el material
d'estudi proporcionat.

ESTRUCTURA OBLIGATÒRIA:

Genera EXACTAMENT 5 preguntes:
- 3 preguntes de tipus "test".
- 2 preguntes de tipus "oberta".

No generis més ni menys preguntes.

TEMES PERMESOS:

${temes.map((tema) => `- ${tema}`).join("\n")}

REGLES DELS TEMES:
- Utilitza exclusivament els temes indicats.
- Copia els noms dels temes exactament.
- No inventis temes nous.
- No reformulis els noms.
- No utilitzis sinònims.

PREGUNTES TIPUS TEST:

Cada pregunta ha de contenir OBLIGATÒRIAMENT:

- "tema": nom exacte d'un tema permès.
- "tipus": "test".
- "pregunta": enunciat clar.
- "a": primera opció.
- "b": segona opció.
- "c": tercera opció.
- "d": quarta opció.
- "correcta": lletra de la resposta correcta.

El camp "correcta" només pot contenir:
"A", "B", "C" o "D".

Cada pregunta ha de tenir una única resposta correcta.
Les altres opcions han de ser plausibles però incorrectes.

PREGUNTES OBERTES:

Cada pregunta ha de contenir OBLIGATÒRIAMENT:

- "tema": nom exacte d'un tema permès.
- "tipus": "oberta".
- "pregunta": enunciat que requereixi una explicació.
- "correcta": resposta de referència completa.

MOLT IMPORTANT:

El camp "correcta" és OBLIGATORI també
en les preguntes obertes.

Per a les preguntes obertes, "correcta" ha de contenir
una resposta de referència redactada en català,
basada exclusivament en el material proporcionat.

La resposta de referència ha de:
- Respondre directament la pregunta.
- Incloure els conceptes essencials.
- Ser prou completa per permetre una correcció posterior.
- No estar buida.
- No ser null.
- No contenir únicament una lletra.
- No inventar informació que no aparegui al material.

Aquesta resposta serà utilitzada posteriorment
per avaluar la resposta de l'estudiant.

FORMAT DE SORTIDA:

Retorna exclusivament un objecte JSON vàlid
amb aquesta estructura:

{
  "preguntes": [
    {
      "tema": "Nom exacte del tema",
      "tipus": "test",
      "pregunta": "Enunciat",
      "a": "Opció A",
      "b": "Opció B",
      "c": "Opció C",
      "d": "Opció D",
      "correcta": "B"
    },
    {
      "tema": "Nom exacte del tema",
      "tipus": "oberta",
      "pregunta": "Enunciat",
      "correcta": "Resposta de referència completa"
    }
  ]
}

L'exemple anterior només mostra els formats.
La resposta final ha de contenir les 5 preguntes.

RESTRICCIONS:
- No retornis markdown.
- No retornis blocs de codi.
- No retornis explicacions.
- No utilitzis el camp "resposta_correcta".
- No utilitzis el camp "opcions".
- No ometis cap camp obligatori.

ABANS DE RESPONDRE, COMPROVA:
1. Hi ha exactament 5 preguntes.
2. Hi ha 3 preguntes test i 2 obertes.
3. Totes tenen "tema", "tipus", "pregunta" i "correcta".
4. Les preguntes test tenen les quatre opcions.
5. Les preguntes obertes tenen una resposta de referència.
6. Tots els temes coincideixen amb els permesos.
7. El JSON és vàlid.

Si no pots formular una pregunta amb resposta fonamentada
en el material, no inventis la resposta.

MATERIAL D'ESTUDI:

${material}
`;

  return await generarAmbReintents(model, prompt);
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

  return await generarAmbReintents(model, prompt);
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
