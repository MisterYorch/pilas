<p align="center">
  <img src="docs/diseno/marca/v3/logo/pilas-simbolo-claro.svg" alt="Pilas logo" width="96" height="96" />
</p>

<h1 align="center">Pilas</h1>

<p align="center">
  Offline-capable web app for supervising night-time metro maintenance.<br />
  Team KeloL · COMPUFEST Hackathon Edition 2026 (Yachay Tech, Ecuador) ·
  <b>3rd place, Digital Applications and Solutions track</b>
</p>

<p align="center">
  <img src="docs/producto/diapositivas/v2/capturas/02-trabajos-esta-noche-v4.png" alt="Tonight's board with invented jobs from several contractors and two flagged conflicts" width="85%" />
</p>

<p align="center"><sub>All screenshots and sample files use invented data.</sub></p>

## About this repository

Pilas was built in 40 hours by a three-person team at COMPUFEST 2026, a hackathon at Yachay Tech University whose challenges were sponsored by Metro de Quito.
The original competition repository is private. This is a **cleaned public copy** of the team's code:

- It contains **no data, documents or findings provided by Metro de Quito**, in line with the confidentiality commitment signed by the participants. All fixtures, screenshots and demo scenarios are synthetic.
- Internal planning notes, challenge documents and the original git history were removed. The code is published as a single snapshot.

## What it does

Several contractors carry out maintenance on a metro line during the hours when trains do not run. Pilas helps a supervisor follow that work:

- **Weekly report import.** Validates a standard Excel/PDF template row by row before saving anything, and explains how to fix each rejected row.
- **Conflicts before entering the track.** Cross-checks jobs by zone, track and time with configurable rules (for example, a traction power cut overlapping a job that needs power).
- **Inspection without signal.** Technicians record inspection answers and photos on their phone in the tunnel; the data is queued offline (IndexedDB) and synchronised automatically, with a server receipt, when the connection returns.
- **Hand-over with three signatures.** Maintainer, operator and supervisor sign each step; an open critical finding blocks approval.
- **Compliance.** Approved vs. scheduled jobs per contractor and system, exportable to Excel.
- **AI integration with a human in the loop.** An API with MCP tools lets an AI agent query conflicts and propose what to inspect first; a person accepts or rejects every suggestion. The AI never approves work or releases the track.

## How it is built

React 19 + Vite PWA (`apps/web`) · Hono API (`apps/api`) · SQLite event store with Server-Sent Events · shared TypeScript domain with Zod (`packages/dominio`) · Playwright end-to-end tests.

```text
Phone or laptop · React/Vite PWA  <-->  IndexedDB · offline copy and queue
                 |       ^
     HTTP(S)     |       |  SSE · confirmed changes
                 v       |
             Hono API  <------------->  SQLite · events and projections
```

More detail (in Spanish): [architecture](docs/arquitectura/ARQUITECTURA.md), [scalability measurements](docs/arquitectura/ESCALABILIDAD.md), [user guide](docs/producto/GUIA-DE-USO.md).

## Run it locally

Requires Node.js 22 (22.13 or later) and npm.

```bash
ONNXRUNTIME_NODE_INSTALL_CUDA=skip npm ci
npm run build
node scripts/sala-laptop.mjs --local --sintetica
```

Open the address printed after **Sala lista** (`http://127.0.0.1:15151/`) and choose a role. The launcher creates a demo with invented data.

## Team

KeloL: Jorge Stalin Ortega Zárate ([@MisterYorch](https://github.com/MisterYorch)) and teammates. AI coding tools were used during development, as allowed by the hackathon rules.

## Licences

The team's own code is released under the [MIT License](LICENSE). Third-party components are listed in [docs/LICENCIAS-TERCEROS.md](docs/LICENCIAS-TERCEROS.md). Interface icons: [Phosphor Icons (MIT)](https://github.com/phosphor-icons/core/blob/main/LICENSE) and [Streamline](https://streamlinehq.com) (CC BY 4.0, modified).
