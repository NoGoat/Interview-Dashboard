# Interview Dashboard

Run `npm start` from the repository root on macOS or Linux with Java 21, Node.js 22.18+ and npm installed. The first run installs missing frontend dependencies and downloads Maven dependencies using the bundled wrapper.

Open [the dashboard](http://127.0.0.1:5173/). Vite starts when the [Spring Boot API](http://127.0.0.1:8080/api/service-usage) is ready. Press Ctrl+C to stop both processes.

If the default ports are occupied, run `API_PORT=8081 WEB_PORT=5174 npm start` and open [port 5174](http://127.0.0.1:5174/).

## Checks

- `npm --prefix frontend test` runs the data handling tests.
- `npm --prefix frontend run build` checks TypeScript and builds the frontend.
- `cd backend && ./mvnw test` runs the backend tests.

Review decisions are local to the current page and reset on reload. The original dataset stays unchanged.
