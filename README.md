# Reloj de ajedrez

Reloj de ajedrez para casa, pensado para jugar con amigos y familiar y para
**aprender a jugar con reloj**: al terminar cada partida muestra cuanto se
tardo en cada jugada y en que parte de la partida se fue el tiempo.

Sitio estatico: HTML, CSS y JavaScript sin dependencias, sin build y sin
backend. Se hospeda en Cloudflare Pages (plan gratuito) o en cualquier
servidor de archivos estaticos.

## Que hace

- **Cinco modos de control de tiempo**: muerte subita, incremento (Fischer),
  retardo simple (US), retardo Bronstein (FIDE) y torneo por periodos (FIDE).
- **Catorce controles oficiales FIDE** listos como preset (norma C.03 §3.3.1).
- **Tiempo desigual** para jugar contra alguien mas fuerte.
- **Estadisticas de la partida**: tiempo por jugada, media, jugada mas larga y
  reparto entre apertura y resto de la partida.
- **Historial** de partidas y estadisticas acumuladas, guardadas en el
  dispositivo.
- Avisos de tiempo bajo, sonido, vibracion, pantalla encendida, pantalla
  partida y mitades orientadas para jugar cara a cara.

## Semantica del reloj (lo que mas se suele equivocar)

| Regla | Como se aplica |
|---|---|
| La jugada se completa al pulsar | El turno cambia al pulsar, no al mover la pieza |
| El primer incremento va por delante | La norma FIDE obliga a lavishlo desde la primera jugada: con 5+3 se ve 5:03 al empezar |
| El incremento se guarda | Con incremento el reloj puede subir; con retardo nunca |
| Bronstein y retardo US dan el mismo resultado | Solo cambia si el retardo se suma a lo que se ve en pantalla |
| Quedarse sin tiempo no siempre es perder | Si al rival le falta material para dar mate, son tablas (art. 6.9 de las Leyes) |
| Al caer la bandera se comprueban las jugadas | Por eso el reloj lleva contador de jugadas y puede avisar del periodo siguiente |

## Probar en local

```bash
cd chess-clock
python3 -m http.server 8080
# abrir http://localhost:8080
```

## Publicar en Cloudflare Pages

### Opcion A — desde Git (recomendada)

1. Sube la carpeta `chess-clock/` a un repositorio en GitHub o GitLab.
2. En el panel de Cloudflare: **Workers & Pages → Create → Pages → Connect to
   Git** y selecciona el repositorio.
3. Configuracion de build:
   - **Framework preset**: None
   - **Build command**: dejar vacio
   - **Build output directory**: `/` (la raiz del repositorio) o `chess-clock`
     si la carpeta esta dentro del repo.
4. **Save and Deploy**. Cloudflare sirve el sitio y genera una URL tipo
   `https://reloj-ajedrez.pages.dev`.

### Opcion B — subida directa con Wrangler

```bash
npm i -g wrangler
wrangler login
wrangler pages deploy . --project-name=reloj-ajedrez
```

Desde la carpeta `chess-clock/`. La URL publica aparece en la salida del
comando.

### Personalizar el dominio

En el proyecto de Pages: **Custom domains → Set up a custom domain**. Un
dominio propio de Cloudflare se configura en el mismo sitio; si es externo,
apunta el CNAME que CloudFace te indica.

## Despliegue de la version web

El service worker cachea la app para que funcione sin conexion. **Al publicar
cambios hay que subir el numero de version** en la primera linea de `sw.js`
(`const CACHE = 'reloj-ajedrez-v2';` → `v3`, `v4`...) para que los
navegadores descenten la version nueva.

## Atajos de teclado

| Tecla | Accion |
|---|---|
| `Espacio` | Pasar el turno (pulsar el reloj) / empezar / continuar |
| `P` | Pausa |
| `R` | Reiniciar |
| `U` | Deshacer la ultima pulsacion |
| `S` | Ajustes |

## Notas tecnicas

- El tiempo se calcula con **marcas de tiempo**, no contando fotogramas: una
  llamada entrante o un cambio de la hora del dispositivo no desvia el reloj.
- El reloj solo responde en la mitad que esta corriendo, de modo que un roce
  accidental no cuesta un turno.
- Se usa la **Wake Lock API** para mantener la pantalla encendida; si el
  navegador no la soporta, la app sigue funcionando igual.
- Los datos (ajustes e historial) se guardan en `localStorage`; nada sale del
  dispositivo.
- Navegadores objetivo: Chrome, Edge, Safari y Firefox recientes. En iPhone y
  Safari la pantalla no se puede bloquear de forma nativa, asi que conviene
  bajar el brillo o usar el modo de pantalla completa.
