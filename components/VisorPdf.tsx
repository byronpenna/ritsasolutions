'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';

// Lector de PDF con pdf.js (mismo render en cualquier navegador, también
// en móvil, donde el visor nativo dentro de un iframe suele fallar).
// pdf.js se carga solo cuando se abre un PDF; el worker lo copia
// `npm run copiar-pdf-worker` a /public (ver package.json).

type PdfJs = typeof import('pdfjs-dist');
let pdfjsPromesa: Promise<PdfJs> | null = null;
function cargarPdfJs() {
  if (!pdfjsPromesa) {
    pdfjsPromesa = import('pdfjs-dist').then((m) => {
      // ?v= evita que un worker viejo en caché choque con otra versión
      m.GlobalWorkerOptions.workerSrc = `/pdf.worker.min.mjs?v=${m.version}`;
      return m;
    });
  }
  return pdfjsPromesa;
}

const ESCALA_MIN = 0.5;
const ESCALA_MAX = 3;
const PASO = 0.25;

interface Props {
  url: string;
  urlDescarga?: string;
  nombre: string;
}

export default function VisorPdf({ url, urlDescarga, nombre }: Props) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState('');
  const [anchoBase, setAnchoBase] = useState<number | null>(null); // ancho de la pág. 1 a escala 1
  const [anchoContenedor, setAnchoContenedor] = useState(0);
  const [escalaManual, setEscalaManual] = useState<number | null>(null); // null = ajustar al ancho
  const [paginaActual, setPaginaActual] = useState(1);
  const contenedor = useRef<HTMLDivElement>(null);

  // abrir el documento (la tarea de carga se destruye al cerrar/cambiar:
  // corta descargas pendientes y libera el worker)
  useEffect(() => {
    let cancelado = false;
    let tarea: import('pdfjs-dist').PDFDocumentLoadingTask | null = null;
    setDoc(null);
    setError('');
    setPaginaActual(1);
    setEscalaManual(null);
    cargarPdfJs()
      .then((pdfjs) => {
        if (cancelado) return null;
        tarea = pdfjs.getDocument({ url });
        return tarea.promise;
      })
      .then(async (d) => {
        if (!d || cancelado) return;
        const p1 = await d.getPage(1);
        if (cancelado) return;
        setAnchoBase(p1.getViewport({ scale: 1 }).width);
        setDoc(d);
      })
      .catch((e: { name?: string }) => {
        if (cancelado) return;
        setError(
          e?.name === 'PasswordException'
            ? 'Este PDF está protegido con contraseña. Descárgalo para abrirlo.'
            : 'No se pudo abrir el PDF. Puedes descargarlo o abrirlo en otra pestaña.'
        );
      });
    return () => {
      cancelado = true;
      tarea?.destroy();
    };
  }, [url]);

  // ancho disponible para "ajustar al ancho"
  useEffect(() => {
    const el = contenedor.current;
    if (!el) return;
    const ro = new ResizeObserver(([entrada]) => setAnchoContenedor(entrada.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const escalaAjustada = anchoBase && anchoContenedor ? Math.min(Math.max((anchoContenedor - 32) / anchoBase, ESCALA_MIN), ESCALA_MAX) : 1;
  const escala = escalaManual ?? escalaAjustada;

  const zoom = (delta: number) =>
    setEscalaManual(Math.min(Math.max(Math.round((escala + delta) / PASO) * PASO, ESCALA_MIN), ESCALA_MAX));

  // página actual según el scroll
  const alDesplazar = useCallback(() => {
    const el = contenedor.current;
    if (!el) return;
    const corte = el.scrollTop + el.clientHeight / 3;
    const paginas = el.querySelectorAll<HTMLElement>('[data-pagina]');
    let actual = 1;
    paginas.forEach((p) => {
      if (p.offsetTop <= corte) actual = Number(p.dataset.pagina);
    });
    setPaginaActual(actual);
  }, []);

  const irA = (n: number) => {
    const el = contenedor.current?.querySelector<HTMLElement>(`[data-pagina="${n}"]`);
    if (el && contenedor.current) contenedor.current.scrollTo({ top: el.offsetTop - 8, behavior: 'smooth' });
  };

  const total = doc?.numPages ?? 0;

  return (
    <div className="visor-pdf">
      <div className="visor-pdf-barra">
        <div className="visor-pdf-grupo">
          <button className="btn btn-secundario btn-chico" onClick={() => irA(paginaActual - 1)} disabled={!doc || paginaActual <= 1} aria-label="Página anterior">
            ‹
          </button>
          <span className="visor-pdf-pagina">
            {doc ? (
              <>
                Página{' '}
                <input
                  type="number"
                  min={1}
                  max={total}
                  value={paginaActual}
                  aria-label="Ir a la página"
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (n >= 1 && n <= total) {
                      setPaginaActual(n);
                      irA(n);
                    }
                  }}
                />{' '}
                de {total}
              </>
            ) : (
              '—'
            )}
          </span>
          <button className="btn btn-secundario btn-chico" onClick={() => irA(paginaActual + 1)} disabled={!doc || paginaActual >= total} aria-label="Página siguiente">
            ›
          </button>
        </div>
        <div className="visor-pdf-grupo">
          <button className="btn btn-secundario btn-chico" onClick={() => zoom(-PASO)} disabled={!doc || escala <= ESCALA_MIN} aria-label="Alejar">
            −
          </button>
          <span className="visor-pdf-zoom">{Math.round(escala * 100)}%</span>
          <button className="btn btn-secundario btn-chico" onClick={() => zoom(PASO)} disabled={!doc || escala >= ESCALA_MAX} aria-label="Acercar">
            +
          </button>
          <button className="btn btn-secundario btn-chico" onClick={() => setEscalaManual(null)} disabled={!doc || escalaManual === null}>
            Ajustar
          </button>
          <a className="btn btn-secundario btn-chico" href={url} target="_blank" rel="noreferrer">
            Abrir en pestaña
          </a>
          {urlDescarga && (
            <a className="btn btn-secundario btn-chico" href={urlDescarga}>
              Descargar
            </a>
          )}
        </div>
      </div>

      <div className="visor-pdf-paginas" ref={contenedor} onScroll={alDesplazar} aria-label={`PDF ${nombre}`}>
        {error && <div className="aviso aviso-error">{error}</div>}
        {!doc && !error && <div className="cargando">Cargando PDF…</div>}
        {doc &&
          Array.from({ length: total }, (_, i) => (
            <Pagina key={i + 1} doc={doc} numero={i + 1} escala={escala} raiz={contenedor} />
          ))}
      </div>
    </div>
  );
}

// Una página: reserva su tamaño de inmediato y se dibuja solo cuando está
// cerca de la vista (PDFs de cientos de páginas no se renderizan de golpe).
function Pagina({
  doc,
  numero,
  escala,
  raiz,
}: {
  doc: PDFDocumentProxy;
  numero: number;
  escala: number;
  raiz: React.RefObject<HTMLDivElement | null>;
}) {
  const caja = useRef<HTMLDivElement>(null);
  const lienzo = useRef<HTMLCanvasElement>(null);
  const [tamano, setTamano] = useState<{ w: number; h: number } | null>(null);
  const [cerca, setCerca] = useState(false);
  const [dibujada, setDibujada] = useState(false);

  useEffect(() => {
    let cancelado = false;
    doc.getPage(numero).then((p) => {
      if (cancelado) return;
      const v = p.getViewport({ scale: escala });
      setTamano({ w: v.width, h: v.height });
    });
    return () => {
      cancelado = true;
    };
  }, [doc, numero, escala]);

  useEffect(() => {
    const el = caja.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setCerca(e.isIntersecting), {
      root: raiz.current,
      rootMargin: '600px 0px',
    });
    io.observe(el);
    return () => io.disconnect();
  }, [raiz]);

  useEffect(() => {
    if (!cerca || !tamano) return;
    let cancelado = false;
    let tarea: { cancel: () => void; promise: Promise<void> } | null = null;
    doc.getPage(numero).then((p) => {
      if (cancelado || !lienzo.current) return;
      // nitidez en pantallas retina, con tope para no crear canvas gigantes
      // (Safari/iOS no dibuja canvas de más de ~16 M píxeles)
      const base = p.getViewport({ scale: escala });
      const MAX_PIXELES = 16_000_000;
      let dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (base.width * base.height * dpr * dpr > MAX_PIXELES) {
        dpr = Math.sqrt(MAX_PIXELES / (base.width * base.height));
      }
      const v = p.getViewport({ scale: escala * dpr });
      const canvas = lienzo.current;
      canvas.width = Math.floor(v.width);
      canvas.height = Math.floor(v.height);
      tarea = p.render({ canvas, viewport: v });
      tarea.promise.then(() => !cancelado && setDibujada(true)).catch(() => undefined);
    });
    return () => {
      cancelado = true;
      tarea?.cancel();
    };
  }, [doc, numero, escala, cerca, tamano]);

  return (
    <div
      ref={caja}
      data-pagina={numero}
      className="visor-pdf-hoja"
      style={tamano ? { width: tamano.w, height: tamano.h } : { width: '100%', height: 400 }}
    >
      <canvas ref={lienzo} style={{ width: '100%', height: '100%' }} />
      {!dibujada && <span className="visor-pdf-cargando">{numero}</span>}
    </div>
  );
}
