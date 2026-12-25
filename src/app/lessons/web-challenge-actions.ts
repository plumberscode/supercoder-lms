"use server";

import { DEEPSEEK_DEFAULTS } from "@/lib/deepseek";
import { KAKAK_STYLE, KAKAK_STYLE_JSON } from "@/lib/ai-persona";
import { descriptionToPlainText } from "@/lib/challenge-description";

import {
  checkHintAllowed,
  getLessonAccess,
  LESSON_ACCESS_DENIED,
} from "@/lib/lesson-access";
import { revalidatePath } from "next/cache";
import { MAX_ATTEMPTS, attemptLimitMessage, attemptsSinceReset } from "@/lib/attempts";
import { createAdminClient } from "@/utils/supabase/admin";
import { awardXp } from "@/lib/xp";
import OpenAI from "openai";
import { WEB_MODE_LABEL, webModeParts, type WebMode } from "@/lib/web-mode";

export async function submitWebChallengeSolution(params: {
  challengeId: string;
  lessonId: string;
  html: string;
  css: string;
  js: string;
}) {
  const access = await getLessonAccess(params.lessonId);
  if (!access) return { error: LESSON_ACCESS_DENIED };
  const { supabase, user } = access;

  // Soal, mode, kunci jawaban & bobot XP dibaca dari database, bukan dari browser.
  const admin = createAdminClient();
  const { data: challenge } = await admin
    .from("web_challenges")
    .select("id, description, mode, reference_html, reference_css, reference_js, max_score")
    .eq("lesson_id", params.lessonId)
    .single();
  if (!challenge || challenge.id !== params.challengeId) {
    return { error: "Soal tidak ditemukan." };
  }
  const mode = challenge.mode as WebMode;

  // Fetch existing submission
  const { data: existing, error: existingError } = await supabase
    .from("submissions")
    .select("id, score, data, attempts_reset_at")
    .eq("student_id", user.id)
    .eq("content_id", params.lessonId)
    .eq("type", "web")
    .maybeSingle();
  // Gagal tertutup: tanpa data kiriman lama, batas jatah tidak bisa dicek.
  if (existingError) {
    console.error("Fetch web submission failed:", existingError);
    return { error: "Gagal memuat kiriman sebelumnya. Silakan coba lagi." };
  }

  const existingAttempts: any[] = existing?.data?.attempts || [];
  const usedAttempts = attemptsSinceReset(existingAttempts, existing?.attempts_reset_at);
  if (usedAttempts >= MAX_ATTEMPTS) {
    return { error: attemptLimitMessage() };
  }

  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey)
    return { error: "AI grading belum dikonfigurasi. Hubungi admin." };

  const openai = new OpenAI({
    baseURL: "https://api.deepseek.com",
    apiKey: apiKey,
  });

  const {
    html: includeHtml,
    css: includeCss,
    js: includeJs,
  } = webModeParts(mode);
  const modeLabel = WEB_MODE_LABEL[mode];
  const subject = mode === "js" ? "JavaScript" : "Web";

  const prompt = `Kamu adalah penilai soal ${subject} (${modeLabel}) untuk siswa pemula.

## Soal / Deskripsi
${descriptionToPlainText(challenge.description)}

## Mode Soal
${modeLabel}
${
  includeHtml
    ? `
## Jawaban HTML Siswa
\`\`\`html
${params.html}
\`\`\`
`
    : ""
}${
  includeCss
    ? `
## Jawaban CSS Siswa
\`\`\`css
${params.css}
\`\`\`
`
    : ""
}${
  includeJs
    ? `
## Jawaban JavaScript Siswa
\`\`\`javascript
${params.js}
\`\`\`
`
    : ""
}
${
  includeHtml
    ? `
## Contoh Jawaban HTML dari Guru (hanya acuan, tidak harus sama)
\`\`\`html
${challenge.reference_html}
\`\`\`
`
    : ""
}${
  includeCss
    ? `
## Contoh Jawaban CSS dari Guru (hanya acuan, tidak harus sama)
\`\`\`css
${challenge.reference_css}
\`\`\`
`
    : ""
}${
  includeJs
    ? `
## Contoh Jawaban JavaScript dari Guru (hanya acuan, tidak harus sama)
\`\`\`javascript
${challenge.reference_js}
\`\`\`
`
    : ""
}
## Instruksi Penilaian
1. HANYA nilai bagian yang sesuai mode soal (${mode}). Jangan kurangi nilai karena CSS/JS tidak ada jika mode tidak memintanya.
2. Contoh jawaban guru HANYA acuan untuk memahami maksud soal. Jawaban siswa TIDAK perlu sama dengan contoh, baik kodenya maupun tampilannya.
3. Nilai berdasarkan dua hal: (a) apakah syarat di deskripsi soal terpenuhi, dan (b) apakah hasilnya rapi dan berjalan dengan baik.
${includeHtml ? "   - HTML: struktur elemen lengkap dan masuk akal untuk soal.\n" : ""}${includeCss ? "   - CSS: tampilan rapi (elemen sejajar, jarak konsisten, teks mudah dibaca, tidak ada yang bertumpuk atau keluar layar) dan teknik yang diminta soal dipakai (mis. display flex). Warna, teks, gambar, ukuran, dan gaya desain yang berbeda dari contoh TIDAK mengurangi nilai.\n" : ""}${includeJs ? (mode === "js" ? "   - JavaScript: logika benar dan output (mis. console.log) sesuai soal. Soal ini tanpa HTML/CSS; jangan kurangi nilai karena itu.\n" : "   - JavaScript: logika benar dan interaksi berjalan sesuai soal.\n") : ""}4. Kurangi nilai HANYA jika syarat soal tidak dikerjakan, tampilan berantakan, ada bagian penting yang hilang, atau ada error.
5. Berikan skor 0-100:
   - 90-100: Syarat soal terpenuhi dan hasilnya rapi (boleh berbeda dari contoh guru)
   - 70-89: Sebagian besar syarat terpenuhi, ada sedikit bagian yang kurang rapi
   - 50-69: Konsep dasar benar tapi ada syarat yang belum dikerjakan atau tampilan cukup berantakan
   - 0-49: Jawaban salah atau sangat tidak lengkap

Balas HANYA dengan JSON valid:
{"score": <number>, "feedback": "<feedback mendidik dalam Bahasa Indonesia>"}

Aturan untuk isi "feedback":
${KAKAK_STYLE_JSON}`;

  let score = 0;
  let feedback = "Tidak dapat menilai jawaban saat ini.";

  try {
    const result = await openai.chat.completions.create({
      ...DEEPSEEK_DEFAULTS,
      messages: [{ role: "user", content: prompt }],
      response_format: { type: "json_object" },
    });
    const responseText = result.choices[0].message.content || "{}";

    try {
      const parsed = JSON.parse(responseText);
      score = typeof parsed.score === "number" ? parsed.score : 0;
      feedback = parsed.feedback || "Tidak ada feedback.";
    } catch (parseErr) {
      const jsonMatch = responseText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        score = typeof parsed.score === "number" ? parsed.score : 0;
        feedback = parsed.feedback || "Tidak ada feedback.";
      } else {
        return { error: "Format respons AI tidak dikenali." };
      }
    }
  } catch (err: any) {
    console.error("Web challenge grading AI error:", err);
    return { error: "Gagal memproses penilaian dengan AI. Silakan coba lagi." };
  }

  const now = new Date().toISOString();
  const newAttempts = [...existingAttempts, { score, feedback, at: now }];
  const bestScore = Math.max(score, existing?.score || 0);

  const data = {
    html: includeHtml ? params.html : "",
    css: includeCss ? params.css : "",
    js: includeJs ? params.js : "",
    attempts: newAttempts,
  };

  if (existing) {
    const { error } = await admin
      .from("submissions")
      .update({
        data,
        score: bestScore,
        graded_at: now,
      })
      .eq("id", existing.id);
    if (error) {
      console.error("Update web challenge submission failed:", error);
      return { error: "Gagal memperbarui: " + error.message };
    }
  } else {
    const { error } = await admin.from("submissions").insert({
      student_id: user.id,
      content_id: params.lessonId,
      type: "web",
      data,
      score: bestScore,
      status: "graded",
      submitted_at: now,
      graded_at: now,
    });
    if (error) {
      console.error("Insert web challenge submission failed:", error);
      return { error: "Gagal menyimpan: " + error.message };
    }
  }

  // Award XP if score >= 70 and first time passing
  let xpEarned = 0;
  if (score >= 70 && (!existing || (existing.score || 0) < 70)) {
    xpEarned = await awardXp(user.id, challenge.max_score ?? 100);
  }

  revalidatePath(`/lessons/${params.lessonId}`);
  revalidatePath("/leaderboard");
  revalidatePath("/dashboard");
  revalidatePath("/admin/gradebook");

  return {
    score,
    feedback,
    bestScore,
    attemptsUsed: usedAttempts + 1,
    totalAttempts: newAttempts.length,
    xpEarned,
  };
}

export async function getWebChallengeHint(params: {
  lessonId: string;
  description: string;
  mode: WebMode;
  studentHtml: string;
  studentCss: string;
  studentJs: string;
  attemptNumber: number;
}): Promise<string> {
  const hintBlocked = await checkHintAllowed(params.lessonId);
  if (hintBlocked) return hintBlocked;

  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) {
    return "Fitur AI Hint belum dikonfigurasi. Hubungi admin untuk mengaktifkan.";
  }

  const {
    html: includeHtml,
    css: includeCss,
    js: includeJs,
  } = webModeParts(params.mode);

  try {
    const openai = new OpenAI({
      baseURL: "https://api.deepseek.com",
      apiKey: apiKey,
    });

    const hintLevel =
      params.attemptNumber <= 1
        ? "Berikan petunjuk yang SANGAT umum, hanya arahkan siswa ke konsep yang benar."
        : params.attemptNumber <= 3
          ? "Berikan petunjuk yang lebih spesifik, tunjukkan bagian kode mana yang mungkin salah."
          : "Berikan petunjuk yang cukup detail, hampir menunjukkan solusi tapi jangan berikan jawaban langsung.";

    const prompt = `Kamu adalah tutor ${params.mode === "js" ? "JavaScript" : "Web"} (${WEB_MODE_LABEL[params.mode]}) yang ramah dan sabar untuk siswa pemula.

Soal: ${descriptionToPlainText(params.description)}
${
  includeHtml
    ? `
## Jawaban HTML Siswa
\`\`\`html
${params.studentHtml}
\`\`\`
`
    : ""
}${
  includeCss
    ? `
## Jawaban CSS Siswa
\`\`\`css
${params.studentCss}
\`\`\`
`
    : ""
}${
  includeJs
    ? `
## Jawaban JavaScript Siswa
\`\`\`javascript
${params.studentJs}
\`\`\`
`
    : ""
}
Ini adalah percobaan ke-${params.attemptNumber} siswa.

${hintLevel}

Berikan hint SINGKAT (maksimal 4 kalimat pendek) dalam Bahasa Indonesia. JANGAN berikan jawaban langsung. Bantu siswa menemukan solusinya sendiri.

${KAKAK_STYLE}`;

    const result = await openai.chat.completions.create({
      ...DEEPSEEK_DEFAULTS,
      messages: [{ role: "user", content: prompt }],
    });
    return (
      result.choices[0].message.content ||
      "Tidak dapat menghasilkan hint saat ini."
    );
  } catch (err: any) {
    console.error("Web challenge hint error:", err);
    return "Maaf, terjadi kesalahan saat meminta bantuan AI. Silakan coba lagi.";
  }
}
