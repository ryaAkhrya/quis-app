// ===== State =====
let userName = "";
let extractedText = "";
let questions = []; // { prompt, options[], answerIndex }
let userAnswers = []; // selected option index per question

// ===== Helpers =====
const $ = (id) => document.getElementById(id);

function show(screenId){
  ["screenName","screenSetup","screenQuiz","screenResult"].forEach(id => $(id).classList.add("hidden"));
  $(screenId).classList.remove("hidden");
}

function setAlert(msg){
  const el = $("alert");
  if(!msg){ el.classList.add("hidden"); el.textContent=""; return; }
  el.textContent = msg;
  el.classList.remove("hidden");
}

function setLoading(on){
  $("loader").classList.toggle("hidden", !on);
  $("btnGenerate").disabled = on || !extractedText;
  $("pdfInput").disabled = on;
  const imgEl = $("imgInput");
  if(imgEl) imgEl.disabled = on;
  $("numQuestions").disabled = on;
}

// Basic stopwords (ID+EN campur) biar keyword lebih “masuk”
const STOP = new Set([
  "yang","dan","atau","dari","di","ke","pada","untuk","dengan","adalah","itu","ini","dalam","sebagai",
  "the","and","or","to","of","in","for","with","is","are","was","were","be","been","by","on","at",
  "a","an","it","this","that"
]);

function normalizeSpace(s){
  return s.replace(/\s+/g," ").trim();
}

function splitSentences(text){
  // Simple sentence splitter
  const clean = normalizeSpace(text);
  return clean
    .split(/(?<=[\.\!\?])\s+/)
    .map(s => s.trim())
    .filter(s => s.length >= 60); // filter biar gak kependekan
}

function pickKeyword(sentence){
  // Ambil kata yang lumayan panjang & bukan stopword
  const words = sentence
    .replace(/[^\p{L}\p{N}\s-]/gu," ")
    .split(/\s+/)
    .map(w => w.trim())
    .filter(Boolean);

  // kandidat: panjang >= 6, bukan angka doang, bukan stopword
  const candidates = words.filter(w => {
    const lw = w.toLowerCase();
    if(STOP.has(lw)) return false;
    if(lw.length < 6) return false;
    if(/^\d+$/.test(lw)) return false;
    return true;
  });

  // pilih yang paling “unik” (panjang terbesar)
  candidates.sort((a,b) => b.length - a.length);
  return candidates[0] || null;
}

function uniq(arr){
  return [...new Set(arr)];
}

function shuffle(arr){
  // Fisher–Yates
  const a = arr.slice();
  for(let i=a.length-1;i>0;i--){
    const j = Math.floor(Math.random()*(i+1));
    [a[i],a[j]] = [a[j],a[i]];
  }
  return a;
}
async function extractTextViaAPI(file){
  const fd = new FormData();
  fd.append("pdf", file);

  // NOTE: pakai relative URL supaya bisa jalan di server yang sama
  const res = await fetch("/api/extract", {
    method: "POST",
    body: fd,
  });

  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Unknown error");
  return data.text;
}

// ===== OCR (in-browser) =====
async function ocrImageInBrowser(file){
  // Tesseract.js must be loaded from index.html
  if(typeof Tesseract === "undefined"){
    throw new Error("Tesseract.js belum ke-load. Pastikan ada script tesseract di index.html");
  }

  // Note: language packs are fetched over network. Default 'eng' is the safest.
  const { data } = await Tesseract.recognize(file, "eng", {
    logger: (m) => {
      // optional progress UI
      if(m.status && typeof m.progress === "number"){
        const pct = Math.round(m.progress * 100);
        const el = $("imgStatus");
        if(el) el.textContent = `OCR: ${m.status} (${pct}%)`;
      }
    }
  });

  return data.text || "";
}
// ===== Question Generator (heuristic) =====
function generateQuestionsFromText(text, n){
  const sentences = splitSentences(text);
  if(sentences.length < 3){
    return { ok:false, reason:"Teksnya kebaca sedikit banget. PDF kamu mungkin scan/foto, atau isinya minim." };
  }

  // pool keywords untuk distractor
  const keywordsPool = uniq(
    sentences
      .map(s => pickKeyword(s))
      .filter(Boolean)
      .map(k => k.toLowerCase())
  );

  if(keywordsPool.length < 6){
    return { ok:false, reason:"Aku kesulitan nemu keyword buat opsi jawaban. Teksnya mungkin terlalu pendek/umum." };
  }

  const chosen = shuffle(sentences).slice(0, Math.min(n, sentences.length));
  const qs = [];

  for(const s of chosen){
    const kw = pickKeyword(s);
    if(!kw) continue;

    const blanked = s.replace(new RegExp(`\\b${kw}\\b`), "_____");
    const correct = kw;

    // distractors: ambil 3 keyword lain
    let distractors = shuffle(
      keywordsPool.filter(k => k !== correct.toLowerCase())
    ).slice(0,3);

    // Capitalize distractor biar rapi (simple)
    distractors = distractors.map(d => d);

    let options = shuffle([correct, ...distractors]);

    const answerIndex = options.findIndex(o => o.toLowerCase() === correct.toLowerCase());

    qs.push({
      prompt: blanked,
      options,
      answerIndex
    });

    if(qs.length >= n) break;
  }

  if(qs.length === 0){
    return { ok:false, reason:"Gagal bikin soal. Coba PDF lain yang bener-bener text-only ya." };
  }

  return { ok:true, questions: qs };
}

// ===== Render Quiz =====
function renderQuiz(){
  const form = $("quizForm");
  form.innerHTML = "";

  questions.forEach((q, idx) => {
    const wrap = document.createElement("div");
    wrap.className = "qItem";

    const title = document.createElement("div");
    title.className = "qTitle";
    title.textContent = `${idx+1}. ${q.prompt}`;
    wrap.appendChild(title);

    const choices = document.createElement("div");
    choices.className = "choices";

    q.options.forEach((opt, j) => {
      const label = document.createElement("label");
      label.className = "choice";

      const radio = document.createElement("input");
      radio.type = "radio";
      radio.name = `q_${idx}`;
      radio.value = String(j);
      radio.addEventListener("change", () => {
        userAnswers[idx] = j;
      });

      const span = document.createElement("span");
      span.textContent = opt;

      label.appendChild(radio);
      label.appendChild(span);
      choices.appendChild(label);
    });

    wrap.appendChild(choices);
    form.appendChild(wrap);
  });

  $("quizMeta").textContent = `${questions.length} soal`;
}

// ===== Finish & Results =====
function finishQuiz(){
  let correct = 0;
  const total = questions.length;

  questions.forEach((q, i) => {
    if(userAnswers[i] === q.answerIndex) correct++;
  });

  $("scoreText").textContent = `${correct}/${total}`;
  $("scorePct").textContent = `${Math.round((correct/Math.max(1,total))*100)}%`;

  const review = $("reviewList");
  review.innerHTML = "";

  questions.forEach((q, i) => {
    const mine = userAnswers[i];
    const isCorrect = mine === q.answerIndex;

    const item = document.createElement("div");
    item.className = "reviewItem";

    const header = document.createElement("div");
    header.innerHTML = `<b>${i+1}. ${q.prompt}</b>
      <span class="badge ${isCorrect ? "ok":"no"}">${isCorrect ? "Benar" : "Salah"}</span>`;
    item.appendChild(header);

    const yourAns = document.createElement("div");
    yourAns.className = "muted small";
    yourAns.style.marginTop = "8px";
    yourAns.textContent = `Jawaban kamu: ${mine === undefined ? "(belum dijawab)" : q.options[mine]}`;
    item.appendChild(yourAns);

    const rightAns = document.createElement("div");
    rightAns.className = "muted small";
    rightAns.textContent = `Jawaban benar: ${q.options[q.answerIndex]}`;
    item.appendChild(rightAns);

    review.appendChild(item);
  });

  show("screenResult");
}

// ===== Wiring UI =====
$("btnStart").addEventListener("click", () => {
  const name = normalizeSpace($("nameInput").value);
  if(!name){
    alert("Masukin nama dulu ya");
    return;
  }
  userName = name;
  $("chipUser").style.display = "inline-block";
  $("chipUser").textContent = ` ${userName}`;

  $("greeting").textContent = `Halo ${userName}! semangat yah ngerjainnya!`;
  show("screenSetup");
});

$("btnBackToName").addEventListener("click", () => {
  show("screenName");
});

$("pdfInput").addEventListener("change", async (e) => {
  setAlert("");
  extractedText = "";
  $("btnGenerate").disabled = true;

  const file = e.target.files?.[0];
  if(!file){
    $("pdfStatus").textContent = "Belum ada file.";
    return;
  }

  // reset image input biar jelas sumbernya
  const imgEl = $("imgInput");
  if(imgEl) imgEl.value = "";
  const imgStatus = $("imgStatus");
  if(imgStatus) imgStatus.textContent = "Belum ada gambar.";

  $("pdfStatus").textContent = `Dipilih: ${file.name}`;
  setLoading(true);

  try{
const text = await extractTextViaAPI(file);
    extractedText = text;

    if(!extractedText || extractedText.length < 400){
      setAlert("PDF kamu kayaknya scan/foto atau teksnya sedikit banget. Upload PDF text-only ya, king 🙏");
      $("btnGenerate").disabled = true;
    } else {
      $("btnGenerate").disabled = false;
      setAlert("");
    }
} catch (err) {
  console.error("PDF read error:", err);

  const msg = err?.message ? err.message : String(err);
  setAlert("Gagal baca PDF: " + msg);

} finally {
  setLoading(false);
}
});

// Image OCR handler
const imgInput = $("imgInput");
if(imgInput){
  imgInput.addEventListener("change", async (e) => {
    setAlert("");
    extractedText = "";
    $("btnGenerate").disabled = true;

    const file = e.target.files?.[0];
    if(!file){
      $("imgStatus").textContent = "Belum ada gambar.";
      return;
    }

    // reset PDF input biar jelas sumbernya
    const pdfEl = $("pdfInput");
    if(pdfEl) pdfEl.value = "";
    $("pdfStatus").textContent = "Belum ada file.";

    $("imgStatus").textContent = `Dipilih: ${file.name}`;
    setLoading(true);

    try{
      const text = await ocrImageInBrowser(file);
      extractedText = text;

      if(!extractedText || extractedText.length < 200){
        setAlert("OCR-nya kebaca dikit banget. Coba foto lebih jelas (tajam, kontras, ga miring) ya, king 🙏");
        $("btnGenerate").disabled = true;
      } else {
        $("btnGenerate").disabled = false;
        setAlert("");
        $("imgStatus").textContent = `Selesai OCR: ${file.name}`;
      }
    } catch(err){
      console.error("OCR error:", err);
      const msg = err?.message ? err.message : String(err);
      setAlert("Gagal OCR gambar: " + msg);
      $("imgStatus").textContent = `Gagal OCR: ${file.name}`;
    } finally {
      setLoading(false);
    }
  });
}

$("btnGenerate").addEventListener("click", () => {
  setAlert("");

  let n = parseInt($("numQuestions").value || "10", 10);
  n = Math.max(1, Math.min(20, n));

  const res = generateQuestionsFromText(extractedText, n);
  if(!res.ok){
    setAlert(res.reason);
    return;
  }

  questions = res.questions;
  userAnswers = new Array(questions.length).fill(undefined);

  renderQuiz();
  show("screenQuiz");
});

$("btnBackToSetup").addEventListener("click", () => {
  show("screenSetup");
});

$("btnFinish").addEventListener("click", (e) => {
  e.preventDefault();
  finishQuiz();
});

$("btnRestart").addEventListener("click", () => {
  // reset minimal
  extractedText = "";
  questions = [];
  userAnswers = [];
  $("pdfInput").value = "";
  $("pdfStatus").textContent = "Belum ada file.";
  const imgEl = $("imgInput");
  if(imgEl) imgEl.value = "";
  const imgStatus = $("imgStatus");
  if(imgStatus) imgStatus.textContent = "Belum ada gambar.";
  $("btnGenerate").disabled = true;
  setAlert("");
  show("screenSetup");
});