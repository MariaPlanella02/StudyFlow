import * as pdfjsLib from 'pdfjs-dist'
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { useEffect, useRef, useState } from 'react'
import './App.css'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker

const API_URL = "http://localhost:3000";

async function apiFetch(
  ruta: string,
  opciones: RequestInit = {}
) {
  return fetch(`${API_URL}${ruta}`, {
    ...opciones,
    credentials: "include",
  });
}

function App() {
  const [material, setMaterial] = useState('')
  const [missatge, setMissatge] = useState('')
  const [carregant, setCarregant] = useState(false)
  const [pantalla, setPantalla] = useState("home");
  const [resumSeleccionat, setResumSeleccionat] = useState<number | null>(null);
  const inputFitxer = useRef<HTMLInputElement>(null)

  const [resums, setResums] = useState<any[]>([]);
  const [preguntes, setPreguntes] = useState<any[]>([]);
  const [preguntaSeleccionada, setPreguntaSeleccionada] =
    useState<number | null>(null);
  const [materialId, setMaterialId] =
    useState<number | null>(null);
  const [respostaUsuari, setRespostaUsuari] = useState("");
  const [resultatResposta, setResultatResposta] =
    useState<string | null>(null);

  const [respostaBloquejada, setRespostaBloquejada] =
    useState(false);

  const [respostaSeleccionada,
    setRespostaSeleccionada] =
    useState<string | null>(null);  

  const [usuari, setUsuari] = useState<{
    id: number;
    nom: string;
    email: string;
  } | null>(null);

  const [comprovantSessio, setComprovantSessio] = useState(true);
  const [modeAcces, setModeAcces] = useState<"login" | "registre">("login");

  const [nomAcces, setNomAcces] = useState("");
  const [emailAcces, setEmailAcces] = useState("");
  const [contrasenyaAcces, setContrasenyaAcces] = useState("");
  const [errorAcces, setErrorAcces] = useState("");
  const [carregantAcces, setCarregantAcces] = useState(false);

  useEffect(() => {
    let actiu = true;

    async function comprovarSessio() {
        try {
          const resposta = await apiFetch("/api/usuari");

          if (resposta.ok) {
            const dades = await resposta.json();

            if (actiu) {
              setUsuari(dades);
            }
          }
        } catch (error) {
          console.error("Error comprovant sessió:", error);
        } finally {
          if (actiu) {
            setComprovantSessio(false);
          }
        }
      }

      comprovarSessio();

      return () => {
        actiu = false;
      };
    }, []);

    async function gestionarAcces() {
      setErrorAcces("");
      setCarregantAcces(true);

      try {
        const ruta =
          modeAcces === "registre"
            ? "/api/registre"
            : "/api/login";

        const resposta = await apiFetch(ruta, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            nom: nomAcces,
            email: emailAcces,
            contrasenya: contrasenyaAcces,
          }),
        });

        const dades = await resposta.json();

        if (!resposta.ok) {
          setErrorAcces(dades.error || "Error d'autenticació");
          return;
        }

        if (modeAcces === "registre") {
          setModeAcces("login");
          setContrasenyaAcces("");
          setErrorAcces("Compte creat. Ara inicia sessió.");
        } else {
          setUsuari(dades.usuari);
          setContrasenyaAcces("");
          setPantalla("home");
        }
      } catch (error) {
        console.error(error);
        setErrorAcces("No s'ha pogut connectar amb el servidor.");
      } finally {
        setCarregantAcces(false);
      }
    }

    async function tancarSessio() {
      try {
        const resposta = await apiFetch("/api/logout", {
          method: "POST",
        });

        if (!resposta.ok) {
          throw new Error("No s'ha pogut tancar la sessió");
        }

        setUsuari(null);
        setMaterial("");
        setMaterialId(null);
        setResums([]);
        setPreguntes([]);
        setResumSeleccionat(null);
        setPreguntaSeleccionada(null);
        setRespostaUsuari("");
        setRespostaSeleccionada(null);
        setResultatResposta(null);
        setRespostaBloquejada(false);
        setPantalla("home");
      } catch (error) {
        console.error(error);
        setMissatge("Error en tancar la sessió.");
      }
    }

  async function handlePdfChange(
    event: React.ChangeEvent<HTMLInputElement>,
  ) {
    const fitxer = event.target.files?.[0]

    if (!fitxer) return

    if (fitxer.type !== 'application/pdf') {
      setMissatge('Selecciona un fitxer PDF vàlid.')
      event.target.value = ''
      return
    }

    setCarregant(true)
    setMissatge('Llegint el PDF...')

    try {
      const dades = await fitxer.arrayBuffer()
      const documentPdf = await pdfjsLib.getDocument({
        data: new Uint8Array(dades),
      }).promise

      const pagines: string[] = []

      for (let numero = 1; numero <= documentPdf.numPages; numero++) {
        const pagina = await documentPdf.getPage(numero)
        const contingut = await pagina.getTextContent()

        const textPagina = contingut.items
          .map((element) => ('str' in element ? element.str : ''))
          .join(' ')

        pagines.push(textPagina)
      }

      const textExtret = pagines.join('\n\n').trim()

      if (!textExtret) {
        setMissatge(
          'No s’ha trobat text seleccionable en aquest PDF. Pot ser un document escanejat.',
        )
        return
      }

      setMaterial(textExtret)
      setMissatge(
        `PDF carregat correctament: ${documentPdf.numPages} pàgina(es).`,
      )
    } catch (error) {
      console.error('Error en llegir el PDF:', error)
      setMissatge('No s’ha pogut llegir el PDF. Prova amb un altre fitxer.')
    } finally {
      setCarregant(false)

      if (inputFitxer.current) {
        inputFitxer.current.value = ''
      }
    }
  }

async function handleSubmit() {
  if (!material.trim()) {
    setMissatge(
      "Escriu o carrega material per començar."
    );
    return;
  }

  try {
    setCarregant(true);

    const resposta = await apiFetch("/api/material", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ material }),
    });

    const dades = await resposta.json();

    setMaterialId(dades.dades.id);

    setResums([
      {
        id: dades.dades.id,
        titol: `Resum ${dades.dades.id}`,
        contingut: dades.resum,
      },
    ]);

    setPantalla("menu");
  } catch (error) {
    console.error(error);

    setMissatge(
      "Error generant el resum."
    );
  } finally {
    setCarregant(false);
  }
}

async function carregarResums() {
  try {
    const resposta = await apiFetch("/api/resums");

    const dades = await resposta.json();

    setResums(
      dades.map((resum: any) => ({
        id: resum.id,
        titol: `Resum ${resum.id}`,
        contingut: resum.resum,
      }))
    );
  } catch (error) {
    console.error(error);
  }
}

async function carregarPreguntes() {
  try {

    if (!materialId) return;

    const resposta = await apiFetch(`/api/preguntes/${materialId}`);

    const dades = await resposta.json();

    setPreguntes(dades);

  } catch (error) {
    console.error(error);
  }
}

async function guardarResposta(
  preguntaId: number,
  respostaUsuari: string,
  correcta: boolean,
  puntuacio?: number,
  feedback?: string
) {

  await apiFetch(
    "/api/resposta",
    {
      method: "POST",
      headers: {
        "Content-Type":
          "application/json",
      },
      body: JSON.stringify({
        preguntaId,
        respostaUsuari,
        correcta,
        puntuacio,
        feedback,
      }),
    }
  );
}

async function carregarResposta(
  preguntaId: number
) {

  const resposta = await apiFetch(
    `/api/resposta/${preguntaId}`
  );

  const dades = await resposta.json();

  return dades;
}

if (comprovantSessio) {
    return (
      <div className="app">
        <main className="main-content">
          <section className="study-card">
            <p>Comprovant sessió...</p>
          </section>
        </main>
      </div>
    );
  }

  if (!usuari) {
    return (
      <div className="app">
        <main className="main-content">
          <section className="study-card">
            <h1>StudyFlow</h1>

            <h2>
              {modeAcces === "login"
                ? "Iniciar sessió"
                : "Crear un compte"}
            </h2>

            {modeAcces === "registre" && (
              <>
                <label>Nom</label>
                <input
                  type="text"
                  value={nomAcces}
                  onChange={(e) => setNomAcces(e.target.value)}
                  placeholder="El teu nom"
                />
              </>
            )}

            <label>Correu electrònic</label>
            <input
              type="email"
              value={emailAcces}
              onChange={(e) => setEmailAcces(e.target.value)}
              placeholder="exemple@correu.com"
            />

            <label>Contrasenya</label>
            <input
              type="password"
              value={contrasenyaAcces}
              onChange={(e) => setContrasenyaAcces(e.target.value)}
              placeholder="La teva contrasenya"
            />

            {errorAcces && (
              <p className="feedback">{errorAcces}</p>
            )}

            <button
              className="primary-button"
              disabled={carregantAcces}
              onClick={gestionarAcces}
            >
              {carregantAcces
                ? "Carregant..."
                : modeAcces === "login"
                  ? "Entrar"
                  : "Registrar-se"}
            </button>

            <p>
              <button
                type="button"
                onClick={() => {
                  setModeAcces(
                    modeAcces === "login" ? "registre" : "login"
                  );
                  setErrorAcces("");
                }}
              >
                {modeAcces === "login"
                  ? "No tens compte? Registra't"
                  : "Ja tens compte? Inicia sessió"}
              </button>
            </p>
          </section>
        </main>
      </div>
    );
  }

if (pantalla === "menu") {
  return (
    <div className="app">
      <main className="main-content">
        <section className="study-card">
          <h1>Material preparat</h1>

          <p>Selecciona què vols fer amb el material.</p>

          <button
            className="primary-button"
            onClick={async () => {
              await carregarResums();
              setPantalla("resums");
            }}
          >
            📖 Resums
          </button>

          <br />
          <br />

          <button
            className="primary-button"
            onClick={async () => {
              await carregarPreguntes();
              setPantalla("preguntes");
            }}
          >
            📝 Qüestionaris
          </button>

        </section>
      </main>
    </div>
  );
}

if (
  pantalla === "resum-detail" &&
  resumSeleccionat !== null
) {
  const resum = resums.find(
    (r) => r.id === resumSeleccionat
  );

  return (
    <div className="app">
      <main className="main-content">
        <section className="study-card">
          <h1>{resum?.titol}</h1>

          <p>{resum?.contingut}</p>

          <button
            className="primary-button"
            onClick={() => setPantalla("resums")}
          >
            ← Tornar
          </button>
        </section>
      </main>
    </div>
  );
}

if (
  pantalla === "pregunta-detail" &&
  preguntaSeleccionada !== null
) {
  const pregunta = preguntes.find(
    (p) => p.id === preguntaSeleccionada
  );

  async function comprovarResposta(
      resposta: string
    ) {

      const correcta =
        resposta.trim().toUpperCase() ===
        pregunta?.resposta_correcta?.toUpperCase();

      await guardarResposta(
        pregunta.id,
        resposta,
        correcta,
      );

      setRespostaSeleccionada(
        resposta
      );

      if (correcta) {
        setResultatResposta(
          "Resposta correcta"
        );
      } else {
        setResultatResposta(
          `Resposta incorrecta. Resposta correcta: ${pregunta?.resposta_correcta}`
        );
      }

      setRespostaBloquejada(true);

    }


  return (
    <div className="app">
      <main className="main-content">
        <section className="study-card">

          <h1>Pregunta</h1>

          <p
            style={{
              color: "#6b7280",
              fontWeight: "bold",
            }}
          >
            Tema: {pregunta?.tema}
          </p>

          <p>
            {pregunta?.pregunta}
          </p>

          {pregunta?.tipus === "test" && (
            <div>

              <button
                className={
                  respostaSeleccionada === "A"
                    ? "primary-button seleccionada"
                    : "primary-button"
                }
                disabled={respostaBloquejada}
                onClick={() =>
                  comprovarResposta("A")
                }
              >
                A. {pregunta?.opcio_a}
              </button>

              <br />
              <br />

              <button
                className={
                  respostaSeleccionada === "B"
                    ? "primary-button seleccionada"
                    : "primary-button"
                }
                disabled={respostaBloquejada}
                onClick={() =>
                  comprovarResposta("B")
                }
              >
                B. {pregunta?.opcio_b}
              </button>

              <br />
              <br />

              <button
                className={
                  respostaSeleccionada === "C"
                    ? "primary-button seleccionada"
                    : "primary-button"
                }
                disabled={respostaBloquejada}
                onClick={() =>
                  comprovarResposta("C")
                }
              >
                C. {pregunta?.opcio_c}
              </button>

              <br />
              <br />

              <button
                className={
                  respostaSeleccionada === "D"
                    ? "primary-button seleccionada"
                    : "primary-button"
                }
                disabled={respostaBloquejada}
                onClick={() =>
                  comprovarResposta("D")
                }
              >
                D. {pregunta?.opcio_d}
              </button>

            </div>
          )}

          {pregunta?.tipus === "oberta" && (
            <>
              <textarea
                disabled={respostaBloquejada}
                rows={6}
                value={respostaUsuari}
                onChange={(e) =>
                  setRespostaUsuari(
                    e.target.value
                  )
                }
                placeholder="Escriu la teva resposta..."
              />

              <br />
              <br />

              <button
                disabled={
                  respostaBloquejada || carregant
                }
                className="primary-button"
                onClick={async () => {

                  setCarregant(true);

                  try {

                    const resposta = await apiFetch(
                      "/api/corregir-oberta",
                      {
                        method: "POST",
                        headers: {
                          "Content-Type": "application/json",
                        },
                        body: JSON.stringify({
                          preguntaId: pregunta.id,
                          respostaUsuari,
                        }),
                      }
                    );

                    const correccio =
                      await resposta.json();

                    await guardarResposta(
                      pregunta.id,
                      respostaUsuari,
                      correccio.correcta,
                      correccio.puntuacio,
                      correccio.feedback
                    );

                    setRespostaSeleccionada(
                      respostaUsuari
                    );

                    setResultatResposta(
                      `Puntuació: ${correccio.puntuacio}/10\n\n${correccio.feedback}`
                    );

                    setRespostaBloquejada(true);

                  } finally {

                    setCarregant(false);

                  }

                }}
              >

                {
                  carregant
                    ? "Corregint..."
                    : "Comprovar resposta"
                }

              </button>
            </>
          )}

          <br />
          <br />

          {resultatResposta && (
            <p className="feedback">
              {resultatResposta}
            </p>
          )}

          <button
            className="primary-button"
            onClick={() =>
              setPantalla("preguntes")
            }
          >
            ← Tornar
          </button>

        </section>
      </main>
    </div>
  );
}


if (pantalla === "preguntes") {
  return (
    <div className="app">
      <main className="main-content">
        <section className="study-card">
          <h1>Qüestionaris</h1>

          <button
            className="primary-button"
            onClick={async () => {

              const resposta = await apiFetch(
                `/api/questionari-adaptat/${materialId}`,
                {
                  method: "POST",
                }
              );

              const dades =
                await resposta.json();

              console.log(dades);

              await carregarPreguntes();

            }}
          >
            Provar qüestionari adaptat
          </button>


          <button
            className="primary-button"
            onClick={() => setPantalla("menu")}
          >
            ← Tornar
          </button>

          <br />
          <br />

          {preguntes.map((pregunta) => (
            <button
              key={pregunta.id}
              className="primary-button"
              onClick={async () => {

                const respostaGuardada =
                  await carregarResposta(
                    pregunta.id
                  );

                if (respostaGuardada) {

                setRespostaBloquejada(true);

                setRespostaUsuari(
                  respostaGuardada.resposta_usuari
                );

                setRespostaSeleccionada(
                  respostaGuardada.resposta_usuari
                );


                if (pregunta.tipus === "oberta") {

                  setResultatResposta(
                    `Puntuació: ${
                      respostaGuardada.puntuacio ?? "N/A"
                    }/10

                    ${respostaGuardada.feedback ?? ""}`
                  );

                }
                else if (respostaGuardada.correcta) {

                  setResultatResposta(
                    "Resposta correcta"
                  );

                }
                else {

                  setResultatResposta(
                    `Resposta incorrecta. Resposta correcta: ${pregunta.resposta_correcta}`
                  );

                }
              } else {

                  setRespostaBloquejada(false);

                  setRespostaUsuari("");

                  setResultatResposta(null);

                  setRespostaSeleccionada(null);

                }

                setPreguntaSeleccionada(
                  pregunta.id
                );

                setPantalla(
                  "pregunta-detail"
                );

              }}
            >
              {pregunta.pregunta}
            </button>
          ))}
        </section>
      </main>
    </div>
  );
}

if (pantalla === "resums") {
  return (
    <div className="app">
      <main className="main-content">
        <section className="study-card">
          <h1>Resums</h1>

          <button
            className="primary-button"
            onClick={() => setPantalla("menu")}
          >
            ← Tornar
          </button>

          <br />
          <br />

          {resums.map((resum) => (
            <button
              key={resum.id}
              className="primary-button"
              onClick={() => {
                setResumSeleccionat(resum.id);
                setPantalla("resum-detail");
              }}
            >
              {resum.titol}
            </button>
          ))}
        </section>
      </main>
    </div>
  );
}

  return (
    <div className="app">
      <header className="topbar">
        <a className="logo" href="/" aria-label="StudyFlow inici">
          <span className="logo-icon">S</span>
          <span>StudyFlow</span>
        </a>
        <span className="header-label">El teu espai d’estudi</span>
        <div>
          <span>Hola, {usuari.nom}</span>

          <button
            type="button"
            onClick={tancarSessio}
          >
            Tancar sessió
          </button>
        </div>
      </header>

      <main className="main-content">
        <section className="welcome">
          <span className="eyebrow">EL TEU APRENENTATGE, AL TEU RITME</span>
          <h1>
            Estudia millor.
            <br />
            <span>Aprèn al teu ritme.</span>
          </h1>
          <p>
            Organitza el teu material, practica amb preguntes i descobreix
            quins conceptes necessites reforçar.
          </p>
        </section>

        <section className="study-card">
          <div className="section-heading">
            <div className="heading-icon">✎</div>
            <div>
              <h2>Comencem a estudiar</h2>
              <p>Enganxa els apunts o selecciona un PDF.</p>
            </div>
          </div>

          <label htmlFor="study-material">Material d’estudi</label>
          <textarea
            id="study-material"
            value={material}
            onChange={(event) => {
              setMaterial(event.target.value)
              setMissatge('')
            }}
            placeholder="Enganxa aquí els teus apunts, conceptes clau o fragments del temari..."
            rows={7}
          />

          <div className="input-footer">
            <span>{material.length} caràcters</span>
            <span>Pots començar amb uns apunts breus</span>
          </div>

          <div className="pdf-section">
            <input
              ref={inputFitxer}
              id="pdf-file"
              className="file-input"
              type="file"
              accept=".pdf,application/pdf"
              onChange={handlePdfChange}
              disabled={carregant}
            />

            <label className="upload-button" htmlFor="pdf-file">
              {carregant ? 'Llegint el PDF...' : '↑ Seleccionar un fitxer PDF'}
            </label>

            <p className="upload-hint">
              PDF amb text seleccionable. El contingut s’afegirà al quadre
              de material.
            </p>
          </div>

          <button
            className="primary-button"
            onClick={handleSubmit}
            disabled={carregant}
          >
            Preparar el material <span aria-hidden="true">→</span>
          </button>

          {missatge && (
            <p className="feedback" role="status">
              {missatge}
            </p>
          )}
        </section>

        <section className="features">
          <article className="feature-card">
            <span className="feature-icon purple">✧</span>
            <h3>Aprenentatge personalitzat</h3>
            <p>Activitats pensades per ajudar-te a avançar.</p>
          </article>

          <article className="feature-card">
            <span className="feature-icon green">✓</span>
            <h3>Practica i repassa</h3>
            <p>Posa a prova els teus coneixements amb preguntes.</p>
          </article>

          <article className="feature-card">
            <span className="feature-icon orange">↗</span>
            <h3>Segueix el teu progrés</h3>
            <p>Identifica els conceptes que necessites reforçar.</p>
          </article>
        </section>

        <footer className="footer">
          StudyFlow · Un pas més cap als teus objectius
        </footer>
      </main>
    </div>
  )
}

export default App
