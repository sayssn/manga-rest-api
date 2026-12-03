import handler from "./index.js";

export async function GET(req) {
  return handler(req);
}

export async function OPTIONS(req) {
  return handler(req);
}
