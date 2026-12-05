export async function enviarMaterial(material: string) {
  const resposta = await fetch("http://localhost:3000/api/material", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      material,
    }),
  });

  if (!resposta.ok) {
    throw new Error("Error del servidor");
  }

  return resposta.json();
}
