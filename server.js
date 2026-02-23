const path = require("path");
const express = require("express");
const multer = require("multer");
const cors = require("cors");
const pdfParse = require("pdf-parse");

const app = express();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

// kalau frontend & backend beda domain, keep CORS
app.use(cors());

// serve static files from /public
app.use(express.static(path.join(__dirname, "public")));

app.post("/api/extract", upload.single("pdf"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: "No file uploaded" });
    if (req.file.mimetype !== "application/pdf") {
      return res.status(400).json({ error: "File must be a PDF" });
    }

    const data = await pdfParse(req.file.buffer);
    const text = (data.text || "").trim();
    return res.json({ text });
  } catch (err) {
    console.error("/api/extract error:", err);
    return res.status(500).json({ error: err?.message || "Failed to extract PDF" });
  }
});

// SPA fallback (optional)
app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Quiz app running on port ${PORT}`));