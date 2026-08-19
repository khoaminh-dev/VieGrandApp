import crypto from "node:crypto";
import http from "node:http";

const port = Number(process.env.PORT || 8090);
const groqApiKey = process.env.GROQ_API_KEY;
const jwtSecret = process.env.SUPABASE_JWT_SECRET;
const maxBodyBytes = 6 * 1024 * 1024;

const json = (res, status, payload) => {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  });
  res.end(JSON.stringify(payload));
};

const base64Url = (value) => Buffer.from(value).toString("base64url");
const decodeBase64UrlJson = (value) => JSON.parse(Buffer.from(value, "base64url").toString("utf8"));

function verifyJwt(token) {
  if (!jwtSecret) throw new Error("OCR proxy chưa được cấu hình JWT.");
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Token không hợp lệ.");
  const [encodedHeader, encodedPayload, signature] = parts;
  const header = decodeBase64UrlJson(encodedHeader);
  const payload = decodeBase64UrlJson(encodedPayload);
  if (header.alg !== "HS256" || !payload.sub || (payload.exp && payload.exp < Math.floor(Date.now() / 1000))) {
    throw new Error("Token không hợp lệ hoặc đã hết hạn.");
  }
  const expected = base64Url(crypto.createHmac("sha256", jwtSecret).update(`${encodedHeader}.${encodedPayload}`).digest());
  if (signature.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
    throw new Error("Token không hợp lệ.");
  }
  return payload;
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBodyBytes) {
        reject(new Error("Ảnh quá lớn."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8"))); }
      catch { reject(new Error("Dữ liệu gửi lên không hợp lệ.")); }
    });
    req.on("error", reject);
  });
}

function parseModelJson(content) {
  const text = String(content || "").trim().replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
  return JSON.parse(text);
}

async function analyze(imageBase64) {
  if (!groqApiKey) throw new Error("OCR proxy chưa được cấu hình Groq.");
  const cleanImage = String(imageBase64).replace(/^data:image\/[^;]+;base64,/, "");
  if (!cleanImage || cleanImage.length > 5 * 1024 * 1024) throw new Error("Ảnh không hợp lệ hoặc quá lớn.");
  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${groqApiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "qwen/qwen3.6-27b",
      temperature: 0,
      reasoning_effort: "none",
      max_completion_tokens: 300,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: "Bạn là OCR máy đo huyết áp. Chỉ đọc số hiển thị rõ trên màn hình. Trả JSON đúng schema: {isValid:boolean,sys:number,dia:number,pulse:number,confidence:number,note:string}. Nếu không chắc, isValid=false và ghi chú ngắn." },
        { role: "user", content: [{ type: "text", text: "Đọc SYS, DIA và PULSE từ ảnh máy đo huyết áp." }, { type: "image_url", image_url: { url: `data:image/jpeg;base64,${cleanImage}` } }] },
      ],
    }),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.error?.message || "OCR provider không phản hồi.");
  const parsed = parseModelJson(body?.choices?.[0]?.message?.content);
  return {
    isValid: Boolean(parsed.isValid) && Number(parsed.sys) > 0 && Number(parsed.dia) > 0,
    sys: Number(parsed.sys) || 0,
    dia: Number(parsed.dia) || 0,
    pulse: Number(parsed.pulse) || 0,
    confidence: Number(parsed.confidence) || 0,
    note: String(parsed.note || ""),
  };
}

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") return json(res, 204, {});
  if (req.method === "GET" && (req.url === "/health" || req.url === "/ocr/health")) return json(res, 200, { ok: true, service: "viegrand-ocr-proxy" });
  if (req.method !== "POST" || req.url !== "/ocr/health") return json(res, 404, { error: "Not found" });
  try {
    const authorization = req.headers.authorization || "";
    if (!authorization.startsWith("Bearer ")) return json(res, 401, { error: "Unauthorized" });
    verifyJwt(authorization.slice(7));
    const input = await readJson(req);
    const result = await analyze(input.imageBase64);
    return json(res, 200, result);
  } catch (error) {
    const message = error?.message || "OCR failed";
    const status = message.includes("Token") || message.includes("Unauthorized") ? 401 : 400;
    return json(res, status, { error: message });
  }
});

server.listen(port, "0.0.0.0", () => console.log(`viegrand-ocr-proxy listening on ${port}`));
