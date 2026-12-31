# Crime Network Relationship Analysis Using Neo4j

An investigative **decision-support** web application that stores persons, organizations, incidents, locations,
vehicles, phone numbers and evidence in a Neo4j graph and lets an investigator explore how they are connected.

> **All data is fictional.** The sample database was invented for this academic project. The system is an
> investigative decision-support tool, not an automated criminality or guilt detection system. Do not use real
> personal information or make unsupported criminal accusations. Investigation data must never be exposed publicly.

## 1. Architecture

```
Browser (React + Tailwind)
   │  JSON over HTTP, JWT bearer token
   ▼
FastAPI backend (Python)
   ├── routers        one router per feature area (auth, dashboard, entities, graph, analytics, reports, users)
   ├── services       Cypher queries, graph algorithms, report building
   ├── core           config, Neo4j driver, security (PBKDF2 + JWT), role dependencies, error handling
   └── Neo4j 5.x  ──►  Graph Data Science (optional) or NetworkX fallback
```

| Layer | Technology | Notes |
| --- | --- | --- |
| Frontend | React 18, Vite, Tailwind CSS 3, React Router 6 | dark navy / charcoal theme, responsive |
| Graph view | Cytoscape.js | interactive network, expand / collapse, filters, path highlighting |
| Charts | Recharts | dashboard statistics |
| Backend | Python 3.10+, FastAPI, Pydantic v2, Uvicorn | REST API under `/api` |
| Database | Neo4j 5.x (Cypher) | constraints and indexes in `database/schema.cypher` |
| Algorithms | Neo4j GDS (Louvain, degree, betweenness, PageRank) **or** NetworkX | chosen by `ANALYTICS_ENGINE` |
| Reports | ReportLab (PDF export) + JSON | stored in Neo4j with the snapshot |
| Auth | PBKDF2-HMAC-SHA256 password hashing, JWT (HS256) | roles: `admin`, `investigator`, `viewer` |

### Folder structure

```
crime-network-analysis/
├── .env.example              environment template (copy to .env)
├── .gitignore
├── docker-compose.yml        Neo4j + backend (frontend built inside the backend image)
├── Dockerfile
├── README.md
├── backend/
│   ├── requirements.txt
│   ├── app/
│   │   ├── main.py           app factory, routers, static frontend, default users
│   │   ├── core/              config, Neo4j driver, security, RBAC deps, exceptions
│   │   ├── models/            Pydantic request / response schemas
│   │   ├── routers/           auth, dashboard, entities, graph, analytics, reports, users, meta
│   │   └── services/          entity, graph, analytics, report, user and audit services
│   └── tests/test_api.py      API test suite (run against a live Neo4j)
├── database/
│   ├── schema.cypher         constraints and indexes
│   ├── sample_data.json      fictional sample dataset
│   ├── load_sample_data.py   loads schema + data
│   ├── validate_sample_data.py
│   └── queries.cypher        documented example queries
├── docs/sample_report/       sample investigation report (PDF, cover HTML, exported data)
└── frontend/
    ├── package.json, vite.config.js, tailwind.config.js
    └── src/
        ├── pages/            Login, Dashboard, EntityList, EntityDetail, NetworkAnalysis,
        │                     RelationshipExplorer, Incidents, Reports, Settings
        ├── components/       layout (sidebar, topbar), graph (GraphCanvas), charts, forms, ui
        ├── context/          AuthContext
        └── lib/              API client, formatting, user preferences
```

## 2. Neo4j schema

Every domain node carries the base label `Entity` plus one type label, so one globally unique `id`
(`P-001`, `ORG-01`, `INC-01`, `LOC-01`, `VEH-01`, `PH-01`, `EV-01`) identifies every record.

| Label | Key properties |
| --- | --- |
| Person | id, name, aliases, age, status, sensitivity |
| Organization | id, name, org_type, status |
| Incident | id, category, description, date, status |
| Location | id, name, district, lat, lng |
| Vehicle | id, plate, make, model |
| PhoneNumber | id, number, phone_type, carrier |
| Evidence | id, description, status |
| User, AuditLog, Report | application accounts, audit trail, saved reports |

| Relationship | From → To | Meaning |
| --- | --- | --- |
| KNOWS | Person → Person | documented acquaintance (weight) |
| MEMBER_OF | Person → Organization | membership (role, since) |
| ASSOCIATED_WITH | Entity → Entity | documented association |
| INVOLVED_IN | Entity → Incident | involvement in an incident (role) |
| LOCATED_AT | Entity → Location | place of residence / activity or incident site |
| USED_VEHICLE | Person → Vehicle | documented use of a vehicle |
| CONNECTED_TO | Person → PhoneNumber | documented use of a phone number |
| LINKED_TO_EVIDENCE | Entity → Evidence | link to an item of evidence |

`database/schema.cypher` creates uniqueness constraints on `Entity.id`, `User.username` and `AuditLog.id`
and indexes for the filters used by the API. All queries in the backend use parameters, never string concatenation.

## 3. Setup (local)

Requirements: Python 3.10+, Node.js 18+, a running Neo4j 5.x database.

1. **Configure**
   ```bash
   cp .env.example .env          # then set the Neo4j password and a JWT secret
   ```
2. **Create the schema and load the fictional sample data**
   ```bash
   pip install -r backend/requirements.txt
   python database/load_sample_data.py
   ```
3. **Run the backend** (serves the built frontend at `http://127.0.0.1:8000`)
   ```bash
   cd backend
   uvicorn app.main:app --reload --port 8000
   ```
4. **Run the frontend in development mode** (optional; API proxied to port 8000)
   ```bash
   cd frontend
   npm install
   npm run dev        # http://127.0.0.1:5173
   npm run build      # writes frontend/dist, served by the backend
   ```

### Demo accounts

| Role | User name | Password | Rights |
| --- | --- | --- | --- |
| admin | `admin` | `Admin@123` | everything, including user management and the audit log |
| investigator | `investigator` | `Investigator@123` | read and write records, run analyses, create reports |
| viewer | `viewer` | `Viewer@123` | read standard records only; sensitive records and write operations are blocked |

Change these values in `.env` before any deployment.

### Docker

```bash
docker compose up --build
docker compose exec backend python ../database/load_sample_data.py
```

The compose file starts Neo4j 5.26 (community edition) and the backend on port 8000.

### Deploy on Vercel

This repository includes `vercel.json`, `api/index.py`, and root `requirements.txt` so the Vite React
frontend (`frontend/dist`) and FastAPI backend (`/api/*`) deploy together as one Vercel project.

1. Import the repository on Vercel and give the project a lowercase name (for example `nosql`).
2. Leave the **Root Directory** at the repository root (`.`). `vercel.json` handles installing and building `frontend/` and routing `/api/*` to `api/index.py`.
3. Add these **Environment Variables** in Vercel Project Settings (use a hosted Neo4j database such as Neo4j AuraDB):
   - `NEO4J_URI` (e.g. `neo4j+s://<id>.databases.neo4j.io`)
   - `NEO4J_USER` (typically `neo4j`)
   - `NEO4J_PASSWORD`
   - `NEO4J_DATABASE` (typically `neo4j`)
   - `JWT_SECRET` (a long random string)
   - `ANALYTICS_ENGINE=networkx` (recommended unless your Neo4j instance has GDS enabled)
   - Optional: `ADMIN_PASSWORD`, `INVESTIGATOR_PASSWORD`, `VIEWER_PASSWORD`
4. Load the schema and synthetic sample data into your hosted Neo4j instance once using `python database/load_sample_data.py` with your local `.env` pointing at that AuraDB instance.
5. Deploy. After deployment, check `https://<your-app>.vercel.app/api/health`.

### Graph Data Science

Centrality and community detection run on **GDS** when the plugin is installed and on **NetworkX** otherwise
(`ANALYTICS_ENGINE=auto`, `gds` or `networkx`). Use **GDS 2.13.x with Neo4j 5.26** (GDS 2.20 requires Neo4j 2025.x and
does not start on 5.26) and allow the procedures with `NEO4J_dbms_security_procedures_unrestricted=gds.*`.
Community numbers are renumbered by size, so they are consistent across pages; the two engines can still produce
slightly different groups because they implement the same algorithms differently.

## 4. Features

| Menu | What it does |
| --- | --- |
| 1 Dashboard | entity, incident, relationship and organization totals, recently added records, connection statistics, category and geographic distribution |
| 2 Criminal Profiles | person records with aliases, status, sensitivity; add / edit / view / delete (investigator and admin only) |
| 3 Network Analysis | degree, betweenness and PageRank tables, communities, relationship strength, network density |
| 4 Relationship Explorer | interactive graph; select a node, view its connections, expand / collapse, filter by type, find and highlight the path between two entities and their shared connections |
| 5 Crime Incidents | searchable and filterable incident table with status, category and date filters |
| 6 Organizations, 7 Locations | organization and location records (vehicles, phone numbers and evidence are listed in the Assets & evidence group) |
| 8 Reports | generate a report with entity details, connections, shortest path, communities and statistics; preview, export PDF / JSON, history |
| 9 Settings | account, schema reference, database and engine status, graph preferences, user management and audit log (admin) |

Every figure shown in the dashboard is computed by a database query at request time; nothing is hard-coded.

## 5. Security

* Passwords are hashed with PBKDF2-HMAC-SHA256 (per-user salt); sessions use signed JWTs.
* Role-based access control on every write route and on user administration and audit endpoints.
* Records marked `sensitive` are returned only to permitted roles.
* Input validation with Pydantic, parameterised Cypher only, centralised error handling.
* Audit log in Neo4j records who did what and when.
* The API is intended for an internal network only; do not expose it to the public Internet.

## 6. Testing

```bash
cd backend
pytest -q
```

The suite starts the application against the configured Neo4j database and covers authentication, role restrictions,
entity CRUD, graph, analytics, search and report endpoints. Test records are removed when each test finishes.

## 7. Main API endpoints

`/api/auth/login`, `/api/auth/me`, `/api/dashboard`, `/api/search`, `/api/graph`, `/api/graph/neighbors/{id}`,
`/api/graph/shortest-path?from=&to=`, `/api/graph/shortest-paths`, `/api/graph/shared-neighbors?a=&b=`,
`/api/analytics/centrality`, `/api/analytics/communities`, `/api/analytics/node/{id}`, `/api/analytics/strength/{id}`,
`/api/analytics/paths`, `/api/reports` (list, create, `/{id}/pdf`), `/api/users`, `/api/audit`, `/api/meta/schema`.
Interactive documentation: `http://127.0.0.1:8000/docs`.
