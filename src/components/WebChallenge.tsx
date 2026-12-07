"use client";

import { useState, useEffect, useRef } from "react";
import CodeEditor from "./CodeEditor";
import { formatHtml } from "@/lib/format-html";
import { MAX_ATTEMPTS, attemptsSinceReset, totalAttempts } from "@/lib/attempts";
import ChallengeDescription from "./ChallengeDescription";
import Celebration, { PASSING_SCORE } from "./Celebration";
import NextLessonButton from "./NextLessonButton";
import ResizeHandle, { usePanelSize } from "./ResizeHandle";
import styles from "./WebChallenge.module.css";
import {
  submitWebChallengeSolution,
  getWebChallengeHint,
} from "@/app/lessons/web-challenge-actions";
import { buildWebPreview } from "@/lib/web-preview";
import { runJavaScript, type CodeResult } from "@/lib/code-runner";
import { webModeParts, type WebMode } from "@/lib/web-mode";

interface WebChallengeData {
  id: string;
  lesson_id: string;
  title: string;
  description: string;
  mode: WebMode;
  starter_html: string;
  starter_css: string;
  starter_js: string;
  max_score: number;
  max_attempts: number;
}

interface Props {
  challenge: WebChallengeData;
  existingSubmission?: { score: number; data: any; attempts_reset_at?: string | null } | null;
  /** Materi berikutnya di mata pelajaran ini; null jika ini materi terakhir. */
  nextLessonId?: string | null;
}

export default function WebChallenge({ challenge, existingSubmission, nextLessonId }: Props) {
  const descPanel = usePanelSize("lms:panel:desc-w");
  const bottomPanel = usePanelSize("lms:panel:bottom-h");
  // Percobaan sebelum reset jatah terakhir: tidak memakai jatah, tetapi tetap dihitung
  // untuk tingkat detail petunjuk AI.
  const priorAttempts =
    totalAttempts(existingSubmission?.data?.attempts) -
    attemptsSinceReset(existingSubmission?.data?.attempts, existingSubmission?.attempts_reset_at);
  const {
    html: includeHtml,
    css: includeCss,
    js: includeJs,
  } = webModeParts(challenge.mode);
  // Mode JavaScript saja: tidak ada halaman untuk dipratinjau, hasilnya di console.
  const jsOnly = challenge.mode === "js";

  const initialHtml =
    existingSubmission?.data?.html || formatHtml(challenge.starter_html || "");
  const initialCss =
    existingSubmission?.data?.css || challenge.starter_css || "";
  const initialJs = existingSubmission?.data?.js || challenge.starter_js || "";

  const [htmlCode, setHtmlCode] = useState(initialHtml);
  const [cssCode, setCssCode] = useState(initialCss);
  const [jsCode, setJsCode] = useState(initialJs);

  const tabs: { key: "html" | "css" | "js"; label: string }[] = [
    ...(includeHtml ? [{ key: "html" as const, label: "📄 HTML" }] : []),
    ...(includeCss ? [{ key: "css" as const, label: "🎨 CSS" }] : []),
    ...(includeJs ? [{ key: "js" as const, label: "⚡ JavaScript" }] : []),
  ];
  const [activeTab, setActiveTab] = useState<"html" | "css" | "js">(
    tabs[0].key,
  );
  const [consoleResult, setConsoleResult] = useState<CodeResult | null>(null);
  const [isRunning, setIsRunning] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [celebration, setCelebration] = useState<{
    score: number;
    xpEarned: number;
    key: number;
  } | null>(null);
  const [gradeResult, setGradeResult] = useState<{
    score: number;
    feedback: string;
  } | null>(null);
  const [bestScore, setBestScore] = useState<number>(
    existingSubmission?.score || 0,
  );
  const [attemptsUsed, setAttemptsUsed] = useState<number>(
    attemptsSinceReset(existingSubmission?.data?.attempts, existingSubmission?.attempts_reset_at),
  );
  const [lastSubmittedHtml, setLastSubmittedHtml] = useState<string>(initialHtml);
  const [lastSubmittedCss, setLastSubmittedCss] = useState<string>(initialCss);
  const [lastSubmittedJs, setLastSubmittedJs] = useState<string>(initialJs);
  const [outputError, setOutputError] = useState<string | null>(null);
  const [hint, setHint] = useState("");
  const [isLoadingHint, setIsLoadingHint] = useState(false);
  const [previewKey, setPreviewKey] = useState(0);

  const iframeRef = useRef<HTMLIFrameElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Pesan & hasil nilai tampil di bawah deskripsi soal yang panjang; tanpa digulir,
  // siswa tidak melihat apa-apa setelah menekan "Nilai Kodeku".
  const resultRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (outputError || gradeResult) {
      resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [outputError, gradeResult]);

  // Live preview with 300ms debounce
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      if (iframeRef.current) {
        iframeRef.current.srcdoc = buildWebPreview(
          htmlCode,
          includeCss ? cssCode : "",
          includeJs ? jsCode : "",
        );
      }
    }, 300);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [htmlCode, cssCode, jsCode, includeCss, includeJs, previewKey]);

  const handleSubmit = async () => {
    if (
      htmlCode === lastSubmittedHtml &&
      cssCode === lastSubmittedCss &&
      jsCode === lastSubmittedJs
    ) {
      setOutputError(
        "Kode belum diubah. Silakan perbaiki kode Anda sebelum submit ulang.",
      );
      return;
    }

    setIsSubmitting(true);
    setGradeResult(null);
    setHint("");
    setOutputError(null);

    try {
      const result = await submitWebChallengeSolution({
        challengeId: challenge.id,
        lessonId: challenge.lesson_id,
        html: includeHtml ? htmlCode : "",
        css: includeCss ? cssCode : "",
        js: includeJs ? jsCode : "",
      });

      if ("error" in result && result.error) {
        setGradeResult({ score: 0, feedback: result.error });
        return;
      }

      setGradeResult({ score: result.score!, feedback: result.feedback! });
      if (result.score! >= PASSING_SCORE) {
        setCelebration({
          score: result.score!,
          xpEarned: result.xpEarned ?? 0,
          key: Date.now(),
        });
      }
      setBestScore(result.bestScore!);
      setAttemptsUsed(
        typeof result.attemptsUsed === "number" && !isNaN(result.attemptsUsed)
          ? result.attemptsUsed
          : attemptsUsed + 1,
      );
      setLastSubmittedHtml(htmlCode);
      setLastSubmittedCss(cssCode);
      setLastSubmittedJs(jsCode);
    } catch (err: any) {
      setGradeResult({
        score: 0,
        feedback: err.message || "Terjadi kesalahan saat menilai.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGetHint = async () => {
    setIsLoadingHint(true);
    try {
      const hintText = await getWebChallengeHint({
        lessonId: challenge.lesson_id,
        description: challenge.description,
        mode: challenge.mode,
        studentHtml: htmlCode,
        studentCss: cssCode,
        studentJs: jsCode,
        attemptNumber: priorAttempts + attemptsUsed,
      });
      setHint(hintText);
    } catch {
      setHint("Maaf, tidak dapat memuat hint saat ini.");
    } finally {
      setIsLoadingHint(false);
    }
  };

  const handleRun = async () => {
    setIsRunning(true);
    setConsoleResult(await runJavaScript(jsCode));
    setIsRunning(false);
  };

  const handleReset = () => {
    setHtmlCode(formatHtml(challenge.starter_html || ""));
    setCssCode(challenge.starter_css || "");
    setJsCode(challenge.starter_js || "");
    setOutputError(null);
    setGradeResult(null);
    setHint("");
    setConsoleResult(null);
    setPreviewKey((prev) => prev + 1);
  };

  const remainingAttempts = MAX_ATTEMPTS - attemptsUsed;
  const isMaxedOut = attemptsUsed >= MAX_ATTEMPTS;

  const getScoreClass = (score: number) => {
    if (score >= 70) return "";
    if (score >= 50) return styles.scoreMid;
    return styles.scoreLow;
  };

  const modeLabel =
    challenge.mode === "html"
      ? "🕸️ HTML"
      : challenge.mode === "html-css"
        ? "🕸️ HTML + CSS"
        : jsOnly
          ? "⚡ JavaScript"
          : "🕸️ HTML + CSS + JS";

  return (
    <div className={styles.container}>
      {celebration && (
        <Celebration
          key={celebration.key}
          score={celebration.score}
          xpEarned={celebration.xpEarned}
          onDone={() => setCelebration(null)}
        />
      )}
      {/* Existing best score banner */}
      {existingSubmission && existingSubmission.score > 0 && (
        <div className={styles.existingScore}>
          🏆 Skor terbaik sebelumnya: {existingSubmission.score}/100
        </div>
      )}

      <div className={styles.splitLayout}>
        {/* Left: Description, Hints & Feedback Panel */}
        <div
          className={styles.descriptionPanel}
          style={
            descPanel.size !== null
              ? ({
                  "--desc-w": `${descPanel.size}px`,
                  "--desc-max": "calc(100% - 360px)",
                } as React.CSSProperties)
              : undefined
          }
        >
          <h2 className={styles.challengeTitle}>{challenge.title}</h2>
          <span className={styles.languageBadge}>{modeLabel}</span>
          <ChallengeDescription
            description={challenge.description}
            className={styles.description}
          />

          <div ref={resultRef} style={{ scrollMarginTop: 16 }} />
          {outputError && (
            <div
              style={{
                color: "#EF4444",
                backgroundColor: "#FEF2F2",
                padding: "10px 14px",
                borderRadius: "8px",
                border: "1px solid #FCA5A5",
                marginBottom: "16px",
                fontSize: "0.8rem",
              }}
            >
              ⚠️ {outputError}
            </div>
          )}

          {/* Grade Result */}
          {gradeResult && (
            <div className={styles.resultPanel}>
              <div
                className={`${styles.scoreDisplay} ${getScoreClass(gradeResult.score)}`}
              >
                <div className={styles.scoreValue}>{gradeResult.score}</div>
                <div className={styles.scoreLabel}>
                  {gradeResult.score >= 90
                    ? "🎉 Luar biasa!"
                    : gradeResult.score >= 70
                      ? "👏 Bagus sekali!"
                      : gradeResult.score >= 50
                        ? "💪 Hampir benar, coba lagi!"
                        : "📚 Pelajari lagi materinya"}
                </div>
              </div>
              <div className={styles.feedbackPanel}>
                <strong
                  style={{
                    display: "block",
                    marginBottom: "6px",
                    color: "#1E293B",
                  }}
                >
                  💬 Feedback dari AI:
                </strong>
                {gradeResult.feedback}
              </div>
              <div className={styles.attemptsInfo}>
                Percobaan terpakai: {attemptsUsed}/{MAX_ATTEMPTS}
              </div>
            </div>
          )}

          {/* Hint section */}
          {gradeResult && gradeResult.score < 100 && !isMaxedOut && (
            <>
              {!hint && (
                <button
                  onClick={handleGetHint}
                  disabled={isLoadingHint}
                  className={styles.hintButton}
                >
                  {isLoadingHint
                    ? "⏳ Sebentar ya..."
                    : "💡 Kasih Petunjuk Dong"}
                </button>
              )}
              {hint && (
                <div className={styles.hintPanel}>
                  <div className={styles.hintTitle}>💡 Petunjuk dari Kakak</div>
                  <div className={styles.hintText}>{hint}</div>
                  <button
                    onClick={handleGetHint}
                    disabled={isLoadingHint}
                    style={{
                      marginTop: "10px",
                      background: "transparent",
                      border: "1px solid #D97706",
                      color: "#92400E",
                      padding: "4px 12px",
                      borderRadius: "6px",
                      fontSize: "0.75rem",
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    {isLoadingHint ? "⏳ Sebentar ya..." : "🔄 Petunjuk Lain, Kak"}
                  </button>
                </div>
              )}
            </>
          )}

          {/* Success panel */}
          {bestScore >= 70 && (
            <div className={styles.successPanel} style={{ marginTop: "16px", padding: "16px" }}>
              <span
                style={{ fontSize: "2rem", display: "block", marginBottom: "8px" }}
              >
                🎉
              </span>
              <h3 style={{ color: "#166534", marginBottom: "6px", fontSize: "1rem" }}>Selamat!</h3>
              <p style={{ color: "#15803D", margin: 0, fontSize: "0.8rem" }}>
                Kamu telah menyelesaikan soal ini dengan skor terbaik{" "}
                {bestScore}/100.
                {bestScore < 100 &&
                  !isMaxedOut &&
                  " Kamu masih bisa mencoba untuk skor lebih tinggi!"}
              </p>
              {nextLessonId && <NextLessonButton lessonId={nextLessonId} />}
            </div>
          )}
        </div>

        {/* Right: Editor + Live Preview */}
        <ResizeHandle axis="x" panel={descPanel} label="Ubah lebar panel soal" min={280} reserve={360} />
        <div className={styles.editorPanel}>
          <div className={styles.editorHeader}>
            <div className={styles.tabBar}>
              {tabs.map((tab) => (
                <button
                  key={tab.key}
                  className={`${styles.tab} ${activeTab === tab.key ? styles.tabActive : ""}`}
                  onClick={() => setActiveTab(tab.key)}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className={styles.buttonGroup}>
              <button
                onClick={handleSubmit}
                disabled={isSubmitting || isMaxedOut}
                className={styles.submitButton}
              >
                {isSubmitting
                  ? "⏳ Lagi dinilai, tunggu ya..."
                  : isMaxedOut
                    ? "🔒 Kesempatan habis"
                    : `🎯 Nilai Kodeku (sisa ${remainingAttempts}x)`}
              </button>
              <button onClick={handleReset} className={styles.resetButton}>
                ↺ Reset
              </button>
            </div>
          </div>

          <div className={styles.editorBody}>
            {activeTab === "html" && (
              <CodeEditor
                language="html"
                value={htmlCode}
                onChange={setHtmlCode}
                height="100%"
              />
            )}
            {activeTab === "css" && includeCss && (
              <CodeEditor
                language="css"
                value={cssCode}
                onChange={setCssCode}
                height="100%"
              />
            )}
            {activeTab === "js" && includeJs && (
              <CodeEditor
                language="javascript"
                value={jsCode}
                onChange={setJsCode}
                height="100%"
              />
            )}
          </div>

          {/* Live Preview, atau Console untuk mode JavaScript saja */}
          <ResizeHandle
            axis="y"
            panel={bottomPanel}
            label={jsOnly ? "Ubah tinggi console" : "Ubah tinggi live preview"}
            min={120}
            reserve={240}
          />
          <div
            className={styles.previewPanel}
            style={
              bottomPanel.size !== null
                ? ({ "--preview-h": `${bottomPanel.size}px`, maxHeight: "calc(100% - 240px)" } as React.CSSProperties)
                : undefined
            }
          >
            {jsOnly ? (
              <>
                <div className={styles.previewHeader}>
                  <span>🖥️ Console</span>
                  <button
                    type="button"
                    onClick={handleRun}
                    disabled={isRunning}
                    className={styles.runButton}
                  >
                    {isRunning ? "⏳ Menjalankan..." : "▶ Jalankan"}
                  </button>
                </div>
                <pre className={styles.consoleBody}>
                  {!consoleResult ? (
                    <span className={styles.consoleMuted}>
                      Klik ▶ Jalankan untuk melihat hasil console.log.
                    </span>
                  ) : (
                    <>
                      {consoleResult.output}
                      {consoleResult.error && (
                        <span className={styles.consoleError}>
                          {consoleResult.output ? "\n" : ""}❌{" "}
                          {consoleResult.error}
                        </span>
                      )}
                      {!consoleResult.output && !consoleResult.error && (
                        <span className={styles.consoleMuted}>
                          (tidak ada output)
                        </span>
                      )}
                    </>
                  )}
                </pre>
              </>
            ) : (
              <>
                <div className={styles.previewHeader}>
                  <span>🖥️ Live Preview</span>
                  <span style={{ color: "#10B981", fontSize: "0.6875rem" }}>
                    ● Live
                  </span>
                </div>
                <iframe
                  ref={iframeRef}
                  className={styles.previewIframe}
                  srcDoc={buildWebPreview(
                    htmlCode,
                    includeCss ? cssCode : "",
                    includeJs ? jsCode : "",
                  )}
                  title="Web Preview"
                  sandbox="allow-scripts"
                />
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
