import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { useEffect, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import './App.css';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:3000";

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
  const [questionaris, setQuestionaris] = useState<any[]>([]);
  const [questionariSeleccionat, setQuestionariSeleccionat] =
    useState<number | null>(null);

  const [resumEditant, setResumEditant] =
    useState<number | null>(null);

  const [titolEditat, setTitolEditat] = useState("");
  const [guardantTitol, setGuardantTitol] = useState(false);

  const [resumPerEliminar, setResumPerEliminar] = useState<{
    id: number;
    titol: string;
  } | null>(null);

  const [eliminant, setEliminant] = useState(false);
  const [errorEliminacio, setErrorEliminacio] = useState("");

  const [estadistiques, setEstadistiques] = useState<{
    totalMaterials: number;
    totalQuestionaris: number;
    preguntesRespostes: number;
    percentatgeEncerts: number;
  } | null>(null);

  type Evolucio = {
    questionariId: number;
    material: string;
    tipus: string;
    respostes: number;
    percentatgePuntuacio: number;
  };

  type TemaReforc = {
    tema: string;
    totalRespostes: number;
    errors: number;
  };

  const [evolucio, setEvolucio] = useState<Evolucio[]>([]);
  const [temesReforc, setTemesReforc] = useState<TemaReforc[]>([]);

  const [editantContingut, setEditantContingut] = useState(false);

  const [contingutEditat, setContingutEditat] = useState("");

  const [preguntesCompletades, setPreguntesCompletades] =
    useState<number[]>([]);

  const [generantAdaptat, setGenerantAdaptat] = useState(false);
  const [errorAdaptat, setErrorAdaptat] = useState("");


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
        temes: Array.isArray(dades.temes?.temes)
          ? dades.temes.temes
          : [],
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

    if (!resposta.ok) {
      throw new Error("Error carregant resums");
    }

    const dades = await resposta.json();

    setResums(
      dades.map((resum: any) => ({
        id: resum.id,
        titol: resum.titol || `Resum ${resum.id}`,
        contingut: resum.resum,
        temes: Array.isArray(resum.temes) ? resum.temes : [],
      }))
    );
  } catch (error) {
    console.error(error);
    setMissatge("No s'han pogut carregar els resums.");
  }
}
async function canviarTitolResum(
  materialId: number,
  titolNou: string
) {
  try {
    const resposta = await apiFetch(
      `/api/material/${materialId}/titol`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          titol: titolNou,
        }),
      }
    );

    const dades = await resposta.json();

    if (!resposta.ok) {
      throw new Error(dades.error || "Error actualitzant el títol");
    }

    setResums((anteriors) =>
      anteriors.map((resum) =>
        resum.id === materialId
          ? { ...resum, titol: dades.material.titol }
          : resum
      )
    );

    await carregarQuestionaris();

    return true;
  } catch (error) {
    console.error(error);
    setMissatge("No s'ha pogut canviar el títol.");
    return false;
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

async function guardarContingutResum() {
  if (resumSeleccionat === null) return;

  try {
    const resposta = await apiFetch(
      `/api/resums/${resumSeleccionat}/contingut`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          contingut: contingutEditat,
        }),
      }
    );

    const dades = await resposta.json();

    if (!resposta.ok) {
      throw new Error(
        dades.error || "No s'ha pogut guardar el resum"
      );
    }

    setResums((anteriors) =>
      anteriors.map((resum) =>
        resum.id === resumSeleccionat
          ? { ...resum, contingut: dades.resum.resum }
          : resum
      )
    );

    setEditantContingut(false);
  } catch (error) {
    alert(
      error instanceof Error
        ? error.message
        : "Error guardant el resum"
    );
  }
}

async function eliminarResum() {
  if (!resumPerEliminar || eliminant) return;

  setEliminant(true);
  setErrorEliminacio("");

  try {
    const resposta = await apiFetch(
      `/api/material/${resumPerEliminar.id}`,
      { method: "DELETE" }
    );

    const dades = await resposta.json();

    if (!resposta.ok) {
      throw new Error(dades.error || "Error eliminant material");
    }

    const idEliminat = resumPerEliminar.id;

    setResums((anteriors) =>
      anteriors.filter((resum) => resum.id !== idEliminat)
    );

    setQuestionaris((anteriors) =>
      anteriors.filter(
        (questionari) => questionari.material_id !== idEliminat
      )
    );

    if (materialId === idEliminat) {
      setMaterialId(null);
      setPreguntes([]);
      setQuestionariSeleccionat(null);
    }

    setResumPerEliminar(null);

  } catch (error) {
    setErrorEliminacio(
      error instanceof Error
        ? error.message
        : "No s'ha pogut eliminar el material"
    );
  } finally {
    setEliminant(false);
  }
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

async function carregarQuestionaris() {
  try {
    const resposta = await apiFetch("/api/questionaris");

    if (!resposta.ok) {
      throw new Error("Error carregant qüestionaris");
    }

    const dades = await resposta.json();
    setQuestionaris(dades);
  } catch (error) {
    console.error(error);
    setMissatge("No s'han pogut carregar els qüestionaris.");
  }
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

  async function carregarProgresPreguntes(
    llistaPreguntes: any[],
    questionariId: number
  ) {
    const preguntesDelQuestionari = llistaPreguntes.filter(
      (pregunta) => pregunta.questionari_id === questionariId
    );

    const resultats = await Promise.all(
      preguntesDelQuestionari.map(async (pregunta) => {
        const resposta = await apiFetch(
          `/api/resposta/${pregunta.id}`
        );

        if (!resposta.ok) {
          throw new Error("Error carregant el progrés");
        }

        const dades = await resposta.json();

        return dades ? pregunta.id : null;
      })
    );

    setPreguntesCompletades(
      resultats.filter((id): id is number => id !== null)
    );
  }

if (pantalla === "estadistiques") {
  return (
    <div className="app">
      <main className="main-content">
        <section className="study-card">
          <h1>El meu progrés</h1>
          <p>Consulta les teves estadístiques d'aprenentatge.</p>

          {estadistiques && (
            <div className="stats-grid">
              <div className="stat-card">
                <h3>Materials d'estudi</h3>
                <strong>{estadistiques.totalMaterials}</strong>
              </div>

              <div className="stat-card">
                <h3>Qüestionaris creats</h3>
                <strong>{estadistiques.totalQuestionaris}</strong>
              </div>

              <div className="stat-card">
                <h3>Respostes registrades</h3>
                <strong>{estadistiques.preguntesRespostes}</strong>
              </div>

              <div className="stat-card">
                <h3>Percentatge d'encerts</h3>
                <strong>
                  {estadistiques.percentatgeEncerts}%
                </strong>
              </div>
            </div>
            
          )}

          <h2>Evolució de les puntuacions</h2>

          <p>
            Puntuació mitjana per qüestionari, combinant
            preguntes tipus test i obertes.
          </p>

          <div className="chart-container">
            {evolucio.length > 0 ? (
              <ResponsiveContainer width="100%" height={300}>
                <LineChart data={evolucio}>
                  <CartesianGrid strokeDasharray="3 3" />

                  <XAxis
                    dataKey="questionariId"
                    tickFormatter={(id) => `Q${id}`}
                  />

                  <YAxis domain={[0, 100]} />

                  <Tooltip />

                  <Line
                    type="monotone"
                    dataKey="percentatgePuntuacio"
                    name="Puntuació (%)"
                    stroke="#6d28d9"
                    strokeWidth={3}
                  />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <p>Encara no hi ha resultats per mostrar.</p>
            )}
          </div>

          <h2>Conceptes que requereixen més reforç</h2>

          <p>
            Temes amb més respostes incorrectes.
          </p>

          <div className="chart-container">
            {temesReforc.length > 0 ? (
              <ResponsiveContainer width="100%" height={320}>
                <BarChart
                  data={temesReforc}
                  layout="vertical"
                  margin={{ left: 45, right: 20 }}
                >
                  <CartesianGrid strokeDasharray="3 3" />

                  <XAxis
                    type="number"
                    allowDecimals={false}
                  />

                  <YAxis
                    type="category"
                    dataKey="tema"
                    width={150}
                  />

                  <Tooltip />

                  <Bar
                    dataKey="errors"
                    name="Errors"
                    fill="#8b5cf6"
                    radius={[0, 6, 6, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <p>Encara no hi ha errors registrats.</p>
            )}
          </div>

          <button
            className="primary-button tornar-button"
            onClick={() => setPantalla("menu")}
            aria-label="Tornar al menú"
          >
            <span aria-hidden="true">↩</span>
            Tornar
          </button>

        </section>
      </main>
    </div>
  );
}

if (pantalla === "menu") {
  return (
    <div className="app">

      <header className="topbar">
        <a
          className="logo"
          href="/"
          aria-label="StudyFlow inici"
        >
          <span className="logo-icon">S</span>
          <span>StudyFlow</span>
        </a>

        <span className="header-label">
          El teu espai d’estudi
        </span>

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
              await carregarQuestionaris();
              setQuestionariSeleccionat(null);
              setPantalla("questionaris");
            }}
          >
            📝 Qüestionaris
          </button>

          <button
            className="primary-button"
            onClick={async () => {
              try {
                const resposta = await apiFetch("/api/estadistiques");

                if (!resposta.ok) {
                  throw new Error("Error carregant estadístiques");
                }

                const dades = await resposta.json();

                setEstadistiques(dades.resumGeneral);
                setEvolucio(
                  dades.evolucio.map((item: any) => ({
                    ...item,
                    percentatgePuntuacio: Number(item.percentatgePuntuacio),
                  }))
                );

                setTemesReforc(dades.temesReforc);

                setPantalla("estadistiques");

              } catch (error) {
                console.error(error);
                setMissatge("No s'han pogut carregar les estadístiques.");
              }
            }}
          >
            📊 El meu progrés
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

          {editantContingut ? (
            <>
              <textarea
                className="resum-editor"
                value={contingutEditat}
                onChange={(e) =>
                  setContingutEditat(e.target.value)
                }
                aria-label="Contingut del resum"
              />

              <div className="resum-editor-actions">
                <button
                  type="button"
                  className="primary-button"
                  onClick={guardarContingutResum}
                >
                  💾 Desar canvis
                </button>

                <button
                  type="button"
                  className="primary-button"
                  onClick={() => {
                    setEditantContingut(false);
                  }}
                >
                  Cancel·lar
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="resum-contingut">
                {resum?.contingut}
              </p>

              <div className="resum-temes">
                <h2>Temes identificats</h2>

                {resum?.temes && resum.temes.length > 0 ? (
                  <div className="resum-temes-list">
                    {resum.temes.map((tema: string, index: number) => (
                      <span
                        key={`${tema}-${index}`}
                        className="resum-tema"
                      >
                        {tema}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p>No hi ha temes identificats per a aquest resum.</p>
                )}
              </div>

              <button
                type="button"
                className="primary-button"
                onClick={() => {
                  setContingutEditat(resum?.contingut ?? "");
                  setEditantContingut(true);
                }}
              >
                ✏️ Editar resum
              </button>
            </>
          )}

          <button
            className="primary-button tornar-button"
            onClick={() => {
              setEditantContingut(false);
              setPantalla("resums");
            }}
            aria-label="Tornar als resums"
          >
            <span aria-hidden="true">↩</span>
            Tornar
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

  async function comprovarResposta(resposta: string) {
    if (!pregunta || respostaBloquejada || carregant) {
      return;
    }

    setCarregant(true);

    try {
      const respostaServidor = await apiFetch("/api/resposta", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          preguntaId: pregunta.id,
          respostaUsuari: resposta,
        }),
      });

      const dades = await respostaServidor.json();

      if (!respostaServidor.ok) {
        setResultatResposta(
          dades.error || "Error corregint la resposta"
        );
        return;
      }

      setRespostaSeleccionada(resposta);
      setResultatResposta(dades.feedback);
      setRespostaBloquejada(true);

      setPreguntesCompletades((anteriors) =>
        anteriors.includes(pregunta.id)
          ? anteriors
          : [...anteriors, pregunta.id]
      );

    } catch (error) {
      console.error(error);
      setResultatResposta("Error de connexió amb el servidor");

    } finally {
      setCarregant(false);
    }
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
                  if (!pregunta || respostaBloquejada || carregant) {
                    return;
                  }

                  if (!respostaUsuari.trim()) {
                    setResultatResposta("Escriu una resposta abans de continuar.");
                    return;
                  }

                  setCarregant(true);

                  try {
                    const resposta = await apiFetch("/api/resposta", {
                      method: "POST",
                      headers: {
                        "Content-Type": "application/json",
                      },
                      body: JSON.stringify({
                        preguntaId: pregunta.id,
                        respostaUsuari,
                      }),
                    });

                    const dades = await resposta.json();

                    if (!resposta.ok) {
                      setResultatResposta(
                        dades.error || "Error corregint la resposta"
                      );
                      return;
                    }

                    setRespostaSeleccionada(respostaUsuari);

                    setResultatResposta(
                      `Puntuació: ${dades.puntuacio}/10\n\n${dades.feedback}`
                    );

                    setRespostaBloquejada(true);

                    setPreguntesCompletades((anteriors) =>
                      anteriors.includes(pregunta.id)
                        ? anteriors
                        : [...anteriors, pregunta.id]
                    );

                  } catch (error) {
                    console.error(error);
                    setResultatResposta("Error de connexió amb el servidor");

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
            className="primary-button tornar-button"
            onClick={() => setPantalla("preguntes")}
            aria-label="Tornar a les preguntes"
          >
            <span aria-hidden="true">↩</span>
            Tornar
          </button>


        </section>
      </main>
    </div>
  );
}

if (pantalla === "questionaris") {
  return (
    <div className="app">
      <main className="main-content">
        <section className="study-card">
          <h1>Els meus qüestionaris</h1>

          <p>
            Selecciona un qüestionari per consultar-ne les preguntes.
          </p>

          {questionaris.length === 0 && (
            <p>Encara no tens qüestionaris guardats.</p>
          )}

          {questionaris.map((questionari) => (
            <button
              key={questionari.id}
              className="primary-button"
              onClick={async () => {
                setMaterialId(questionari.material_id);
                setQuestionariSeleccionat(questionari.id);

                const resposta = await apiFetch(
                  `/api/preguntes/${questionari.material_id}`
                );

                if (!resposta.ok) {
                  setMissatge("Error carregant preguntes.");
                  return;
                }

                const dades = await resposta.json();

                setPreguntes(dades);
                setPreguntesCompletades([]);

                try {
                  await carregarProgresPreguntes(dades, questionari.id);
                } catch (error) {
                  console.error("Error carregant el progrés:", error);
                }

                setPantalla("preguntes");
              }}
            >
              <strong>
              {questionari.adaptat
                  ? "Qüestionari adaptat"
                  : "Qüestionari inicial"}
                {" "}#{questionari.id}
              </strong>

              <p>
                Material: {questionari.titol_material}
              </p>

              <span>
                {questionari.total_preguntes} preguntes
              </span>
            </button>
          ))}

          <button
            className="primary-button tornar-button"
            onClick={() => setPantalla("menu")}
            aria-label="Tornar al menú"
          >
            <span aria-hidden="true">↩</span>
            Tornar
          </button>

        </section>
      </main>
    </div>
  );
}

if (pantalla === "preguntes") {

  const preguntesActuals = preguntes.filter(
    (pregunta) =>
      pregunta.questionari_id === questionariSeleccionat
  );

  const totalPreguntes = preguntesActuals.length;

  const totalCompletades = preguntesActuals.filter(
    (pregunta) => preguntesCompletades.includes(pregunta.id)
  ).length;

  const percentatgeProgres =
    totalPreguntes > 0
      ? (totalCompletades / totalPreguntes) * 100
      : 0;

  const questionariActual = questionaris.find(
    (q) => q.id === questionariSeleccionat
  );

  const esQuestionariInicial =
    questionariActual?.adaptat === false;

  const questionariComplet =
    totalPreguntes === 5 &&
    totalCompletades === 5;

  const adaptatCreat = questionaris.some(
    (q) =>
      q.material_id === materialId &&
      q.adaptat === true
  );

  return (
    <div className="app">
      <header className="topbar">
        <a
          className="logo"
          href="/"
          aria-label="StudyFlow inici"
        >
          <span className="logo-icon">S</span>
          <span>StudyFlow</span>
        </a>

        <span className="header-label">
          El teu espai d’estudi
        </span>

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
        <section className="study-card">
          <h1>Qüestionaris</h1>

          <div className="questionari-progress">
            <div className="questionari-progress-info">
              <strong>Progrés del qüestionari</strong>

              <span>
                {totalCompletades} de {totalPreguntes} preguntes completades
              </span>
            </div>

            <div
              className="questionari-progress-track"
              role="progressbar"
              aria-label="Progrés del qüestionari"
              aria-valuemin={0}
              aria-valuemax={totalPreguntes}
              aria-valuenow={totalCompletades}
            >
              <div
                className="questionari-progress-fill"
                style={{ width: `${percentatgeProgres}%` }}
              />
            </div>

            <p className="questionari-progress-pending">
              {totalPreguntes - totalCompletades} preguntes pendents
            </p>
          </div>

          <button
            className="primary-button tornar-button"
            onClick={() => setPantalla("questionaris")}
            aria-label="Tornar als qüestionaris"
          >
            <span aria-hidden="true">↩</span>
            Tornar
          </button>

          {preguntes
          .filter(
            (pregunta) =>
              pregunta.questionari_id === questionariSeleccionat
          )
          .map((pregunta) => (
            <button
              key={pregunta.id}
              className={`primary-button pregunta-list-button ${
                preguntesCompletades.includes(pregunta.id)
                  ? "pregunta-completada"
                  : "pregunta-pendent"
              }`}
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
                    `Resposta incorrecta. Resposta correcta: ${respostaGuardada.resposta_correcta}`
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
              <span className="pregunta-list-text">
                {pregunta.pregunta}
              </span>

              <span
                className={`pregunta-estat ${
                  preguntesCompletades.includes(pregunta.id)
                    ? "estat-completada"
                    : "estat-pendent"
                }`}
              >
                {preguntesCompletades.includes(pregunta.id)
                  ? "✓ Completada"
                  : "Pendent"}
              </span>
            </button>
          ))}

          {esQuestionariInicial && (
            <div className="adaptat-section">
              <button
                type="button"
                className={`primary-button adaptat-button ${
                  adaptatCreat ? "adaptat-creat" : ""
                }`}
                disabled={
                  !questionariComplet ||
                  adaptatCreat ||
                  generantAdaptat
                }
                onClick={async () => {
                  if (
                    !questionariComplet ||
                    adaptatCreat ||
                    generantAdaptat ||
                    materialId === null
                  ) {
                    return;
                  }

                  setGenerantAdaptat(true);
                  setErrorAdaptat("");

                  try {
                    const resposta = await apiFetch(
                      `/api/questionari-adaptat/${materialId}`,
                      {
                        method: "POST",
                      }
                    );

                    const dades = await resposta.json();

                    if (!resposta.ok) {
                      throw new Error(
                        dades.error ||
                          "No s'ha pogut generar el qüestionari adaptat"
                      );
                    }

                    // Recuperar els qüestionaris guardats a PostgreSQL
                    await carregarQuestionaris();

                  } catch (error) {
                    setErrorAdaptat(
                      error instanceof Error
                        ? error.message
                        : "Error generant el qüestionari adaptat"
                    );
                  } finally {
                    setGenerantAdaptat(false);
                  }
                }}
              >
                {adaptatCreat
                  ? "✓ Qüestionari adaptat creat"
                  : generantAdaptat
                    ? "Generant qüestionari..."
                    : questionariComplet
                      ? "Generar qüestionari adaptat"
                      : `Completa les preguntes (${totalCompletades}/5)`}
              </button>

              {!questionariComplet && !adaptatCreat && (
                <p className="adaptat-help">
                  Respon les 5 preguntes del qüestionari inicial
                  per desbloquejar el qüestionari adaptat.
                </p>
              )}

              {adaptatCreat && (
                <p className="adaptat-success">
                  El qüestionari adaptat ja està disponible
                  a la llista de qüestionaris.
                </p>
              )}

              {errorAdaptat && (
                <p className="feedback" role="alert">
                  {errorAdaptat}
                </p>
              )}
            </div>
          )}

        </section>
      </main>
    </div>
  );
}

if (pantalla === "resums") {
  return (
    <div className="app">
      <header className="topbar">
        <a
          className="logo"
          href="/"
          aria-label="StudyFlow inici"
        >
          <span className="logo-icon">S</span>
          <span>StudyFlow</span>
        </a>

        <span className="header-label">
          El teu espai d’estudi
        </span>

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
        <section className="study-card">
          <h1>Resums</h1>

          <button
            className="primary-button tornar-button"
            onClick={() => setPantalla("menu")}
            aria-label="Tornar al menú"
          >
            <span aria-hidden="true">↩</span>
            Tornar
          </button>

          <br />
          <br />

          {resumPerEliminar && (
            <div className="delete-overlay">
              <div
                className="delete-modal"
                role="alertdialog"
                aria-modal="true"
                aria-labelledby="delete-title"
                aria-describedby="delete-description"
              >
                <h2 id="delete-title">Eliminar material d'estudi?</h2>

                <p id="delete-description">
                  Vols eliminar "{resumPerEliminar.titol}"?
                  També s'eliminaran tots els qüestionaris inicials
                  i adaptats, les preguntes, les respostes i els
                  resultats associats.
                  Aquesta acció no es pot desfer.
                </p>

                {errorEliminacio && (
                  <p className="feedback" role="alert">
                    {errorEliminacio}
                  </p>
                )}

                <div className="delete-modal-actions">
                  <button
                    type="button"
                    className="delete-cancel-button"
                    disabled={eliminant}
                    onClick={() => setResumPerEliminar(null)}
                  >
                    Cancel·lar
                  </button>

                  <button
                    type="button"
                    className="delete-confirm-button"
                    disabled={eliminant}
                    onClick={eliminarResum}
                  >
                    {eliminant ? "Eliminant..." : "Sí, eliminar-ho tot"}
                  </button>
                </div>
              </div>
            </div>
          )}

          {resums.map((resum) => (
            <div key={resum.id} className="resum-item">

              {resumEditant === resum.id ? (
                <div className="resum-row">
                  <input
                    type="text"
                    className="primary-button resum-title-input"
                    value={titolEditat}
                    maxLength={255}
                    onChange={(e) => setTitolEditat(e.target.value)}
                    placeholder="Nom del material"
                    aria-label="Editar nom del resum"
                    autoFocus
                    onKeyDown={async (e) => {
                      if (e.key === "Escape") {
                        setResumEditant(null);
                      }
                    }}
                  />

                  <button
                    type="button"
                    className="resum-icon-button resum-save-button"
                    title="Guardar"
                    aria-label="Guardar nom del resum"
                    disabled={guardantTitol || !titolEditat.trim()}
                    onClick={async () => {
                      setGuardantTitol(true);

                      try {
                        const correcte = await canviarTitolResum(
                          resum.id,
                          titolEditat
                        );

                        if (correcte) {
                          setResumEditant(null);
                        }
                      } finally {
                        setGuardantTitol(false);
                      }
                    }}
                  >
                    ✓
                  </button>

                  <button
                    type="button"
                    className="resum-icon-button resum-cancel-button"
                    title="Cancel·lar"
                    aria-label="Cancel·lar edició"
                    disabled={guardantTitol}
                    onClick={() => setResumEditant(null)}
                  >
                    ✕
                  </button>
                </div>
              ) : (
                <div className="resum-row">
                  <button
                    type="button"
                    className="primary-button resum-title-button"
                    onClick={() => {
                      setResumSeleccionat(resum.id);
                      setPantalla("resum-detail");
                    }}
                  >
                    {resum.titol}
                  </button>

                  <button
                    type="button"
                    className="resum-icon-button"
                    title="Canviar nom"
                    aria-label={`Canviar nom de ${resum.titol}`}
                    onClick={() => {
                      setResumEditant(resum.id);
                      setTitolEditat(resum.titol);
                    }}
                  >
                    ✏️
                  </button>

                  <button
                    type="button"
                    className="resum-icon-button resum-delete-button"
                    title="Eliminar"
                    aria-label={`Eliminar ${resum.titol}`}
                    onClick={() => {
                      setResumPerEliminar({
                        id: resum.id,
                        titol: resum.titol,
                      });
                      setErrorEliminacio("");
                    }}
                  >
                    🗑️
                  </button>
                </div>
              )}
            </div>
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

          <button
            className="primary-button"
            onClick={async () => {
              await carregarResums();
              setPantalla("menu");
            }}
          >
            📚 El meu material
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
