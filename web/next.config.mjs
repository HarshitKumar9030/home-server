const dev = process.env.NODE_ENV !== "production";
const api = process.env.FOLIOO_API ?? "http://127.0.0.1:8080";

/** Static export in production (served by the Rust core); proxy to it in dev. */
export default dev
  ? { async rewrites() { return [{ source: "/api/:p*", destination: `${api}/api/:p*` }]; } }
  : { output: "export", images: { unoptimized: true } };
