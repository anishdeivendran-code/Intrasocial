# IntraSocial Workspace Instructions

- Run the full development app with `npm.cmd run dev` from the repository root.
- The client is React/Vite in `src/`; the API is Express in `server/index.js`; schema changes belong in `server/schema.sql`.
- Keep database access parameterized through `server/db.js` and use `server/index.js` authorization middleware for protected routes.
- Preserve the LAN boundary: bind services to `0.0.0.0`, keep MySQL private to the host, and do not claim feed content is end-to-end encrypted.
- Store uploaded files only under the configured upload directory, validate image type and size, and never commit `.env` or uploaded employee content.
- For user-owned records, enforce ownership on the server; do not rely on hidden frontend controls for authorization.
- Validate changes with `npm.cmd run lint` and `npm.cmd run build`; API changes should also pass `node --check server/index.js`.
