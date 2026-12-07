"use client";

import { useState, useRef, useCallback } from "react";
import CodeEditor from "./CodeEditor";
import { formatHtml } from "@/lib/format-html";
import { MAX_ATTEMPTS, attemptsSinceReset, totalAttempts } from "@/lib/attempts";
import ChallengeDescription from "./ChallengeDescription";
import Celebration, { PASSING_SCORE } from "./Celebration";
import NextLessonButton from "./NextLessonButton";
import ResizeHandle, { usePanelSize } from "./ResizeHandle";
import styles from "./code-challenge.module.css";
import {
  submitHtmlJsSolution,
  getHtmlJsHint,
} from "@/app/lessons/html-js-actions";
import {
  createSandboxedIframe,
  executeJsInIframe,
  destroyIframe,
} from "@/lib/iframe-runner";

interface CodingChallenge {
  id: string;
  lesson_id: string;
  title: string;
  description: string;
  language: "html-js";
  starter_code: string;
  starter_html?: string;
  hints: string[];
  max_score: number;
  max_attempts?: number;
}

interface TestCase {
  id: string;
  title: string;
  input: string;
  expected_output: string;
  is_hidden: boolean;
  order_index: number;
}

interface Props {
  challenge: CodingChallenge;
  testCases: TestCase[];
  existingSubmission?: { score: number; data: any; attempts_reset_at?: string | null } | null;
  /** Materi berikutnya di mata pelajaran ini; null jika ini materi terakhir. */
  nextLessonId?: string | null;
}

export default function HtmlJsChallenge({
  challenge,
  testCases,
  existingSubmission,
  nextLessonId,
}: Props) {
  const descPanel = usePanelSize("lms:panel:desc-w");
  const bottomPanel = usePanelSize("lms:panel:bottom-h");
  // Percobaan sebelum reset jatah terakhir: tidak memakai jatah, tetapi tetap dihitung
  // untuk tingkat detail petunjuk AI.
  const priorAttempts =
    totalAttempts(existingSubmission?.data?.attempts) -
    attemptsSinceReset(existingSubmission?.data?.attempts, existingSubmission?.attempts_reset_at);
  const initialHtml =
    existingSubmission?.data?.html || formatHtml(challenge.starter_html || "");
  const initialJs =
    existingSubmission?.data?.code || challenge.starter_code || "";

  const [htmlCode, setHtmlCode] = useState(initialHtml);
  const [jsCode, setJsCode] = useState(initialJs);
  const [activeTab, setActiveTab] = useState<"html" | "js">("html");
  const [output, setOutput] = useState("");
  const [outputError, setOutputError] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // AI Grading states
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
  const [lastSubmittedHtml, setLastSubmittedHtml] =
    useState<string>(initialHtml);
  const [lastSubmittedJs, setLastSubmittedJs] = useState<string>(initialJs);

  const [hint, setHint] = useState("");
  const [isLoadingHint, setIsLoadingHint] = useState(false);
  const [previewActive, setPreviewActive] = useState(false);

  const previewContainerRef = useRef<HTMLDivElement>(null);
  const currentIframeRef = useRef<HTMLIFrameElement | null>(null);

  const visibleTests = testCases.filter((tc) => !tc.is_hidden);

  const clearPreview = useCallback(() => {
    if (currentIframeRef.current) {
      destroyIframe(currentIframeRef.current);
      currentIframeRef.current = null;
    }
  }, []);

  const handleRun = async () => {
    setIsRunning(true);
    setOutput("");
    setOutputError(null);
    clearPreview();

    try {
      if (!previewContainerRef.current)
        throw new Error("Preview container not found");

      const iframe = await createSandboxedIframe(
        previewContainerRef.current,
        htmlCode,
        true,
      );
      currentIframeRef.current = iframe;
      setPreviewActive(true);

      // Execute JS
      const result = await executeJsInIframe(iframe, jsCode);
      setOutput(result.output);
      setOutputError(result.error);
    } catch (err: any) {
      setOutputError(err.message || "Terjadi kesalahan");
    } finally {
      setIsRunning(false);
    }
  };

  const handleSubmit = async () => {
    if (htmlCode === lastSubmittedHtml && jsCode === lastSubmittedJs) {
      setOutputError(
        "Kode belum diubah. Silakan perbaiki kode Anda sebelum submit ulang.",
      );
      return;
    }

    setIsSubmitting(true);
    setGradeResult(null);
    setHint("");
    clearPreview();

    try {
      const result = await submitHtmlJsSolution({
        challengeId: challenge.id,
        lessonId: challenge.lesson_id,
        html: htmlCode,
        js: jsCode,
      });

      if ("error" in result && result.error) {
        setOutputError(result.error);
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
      setLastSubmittedJs(jsCode);
    } catch (err: any) {
      setOutputError(err.message || "Terjadi kesalahan saat menilai kodemu");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGetHint = async () => {
    setIsLoadingHint(true);
    try {
      const hintText = await getHtmlJsHint({
        lessonId: challenge.lesson_id,
        description: challenge.description,
        studentHtml: htmlCode,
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

  const handleReset = () => {
    setHtmlCode(formatHtml(challenge.starter_html || ""));
    setJsCode(challenge.starter_code || "");
    setOutput("");
    setOutputError(null);
    setGradeResult(null);
    setHint("");
    clearPreview();
    setPreviewActive(false);
  };

  const maxAttempts = MAX_ATTEMPTS;
  const remainingAttempts = maxAttempts - attemptsUsed;
  const isMaxedOut = attemptsUsed >= maxAttempts;

  const getScoreClass = (score: number) => {
    if (score >= 70) return "";
    if (score >= 50) return styles.scoreMid;
    return styles.scoreLow;
  };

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
      {existingSubmission && existingSubmission.score > 0 && (
        <div className={styles.existingScore}>
          🏆 Skor terbaik sebelumnya: {existingSubmission.score}/100
        </div>
      )}

      <div className={styles.splitLayout}>
        {/* Left Panel: Description */}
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
          <span
            className={`${styles.languageBadge} ${styles.languageBadgeHtmlJs}`}
          >
            🌐 HTML + JavaScript
          </span>
          <ChallengeDescription
            description={challenge.description}
            className={styles.description}
          />
        </div>

        {/* Right Panel: Editor + Preview */}
        <ResizeHandle axis="x" panel={descPanel} label="Ubah lebar panel soal" min={280} reserve={360} />
        <div className={styles.editorPanel}>
          {/* Header with buttons */}
          <div className={styles.editorHeader}>
            <span className={styles.editorLabel}>🌐 HTML + JS Editor</span>
            <div className={styles.buttonGroup}>
              <button
                onClick={handleRun}
                disabled={isRunning || isSubmitting}
                className={styles.runButton}
              >
                {isRunning ? "⏳ Menjalankan..." : "▶ Jalankan"}
              </button>
              <button
                onClick={handleSubmit}
                disabled={isRunning || isSubmitting || isMaxedOut}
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

          {/* Tab Bar */}
          <div className={styles.tabBar}>
            <button
              className={`${styles.tab} ${activeTab === "html" ? styles.tabActive : ""}`}
              onClick={() => setActiveTab("html")}
            >
              📄 HTML
            </button>
            <button
              className={`${styles.tab} ${activeTab === "js" ? styles.tabActive : ""}`}
              onClick={() => setActiveTab("js")}
            >
              ⚡ JavaScript
            </button>
          </div>

          {/* Editors (show/hide based on tab) */}
          <div className={styles.editorBody} style={{ display: activeTab === "html" ? "block" : "none", height: "100%" }}>
            <CodeEditor
              language="html"
              value={htmlCode}
              onChange={setHtmlCode}
              height="100%"
            />
          </div>
          <div className={styles.editorBody} style={{ display: activeTab === "js" ? "block" : "none", height: "100%" }}>
            <CodeEditor
              language="javascript"
              value={jsCode}
              onChange={setJsCode}
              height="100%"
            />
          </div>

          {/* Live Preview */}
          <ResizeHandle axis="y" panel={bottomPanel} label="Ubah tinggi preview" min={120} reserve={260} />
          <div
            className={styles.previewPanel}
            style={
              bottomPanel.size !== null
                ? { flex: "none", height: bottomPanel.size, maxHeight: "calc(100% - 260px)" }
                : undefined
            }
          >
            <div className={styles.previewHeader}>
              <span>🖥️ Preview</span>
              {previewActive && (
                <span style={{ color: "#10B981", fontSize: "0.6875rem" }}>
                  ● Live
                </span>
              )}
            </div>
            <div
              ref={previewContainerRef}
              style={{ position: "relative", minHeight: "200px" }}
            >
              {!previewActive && (
                <div className={styles.previewPlaceholder}>
                  Klik &quot;Jalankan&quot; untuk melihat preview HTML...
                </div>
              )}
            </div>
          </div>

          {/* Console Output */}
          {(output || outputError) && (
            <div
              className={styles.consolePanel}
              style={{ borderRadius: "12px", marginTop: "12px" }}
            >
              <span className={styles.consoleLabel}>📟 Console Output</span>
              {outputError && (
                <div className={styles.errorText}>{outputError}</div>
              )}
              {output && <div>{output}</div>}
            </div>
          )}
        </div>
      </div>

      {/* Grade Result */}
      {gradeResult && (
        <div className={styles.resultPanel} style={{ marginTop: "24px" }}>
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
          <div
            className={styles.feedbackPanel}
            style={{
              marginTop: "16px",
              padding: "16px",
              backgroundColor: "#F8FAFC",
              borderRadius: "8px",
              border: "1px solid #E2E8F0",
            }}
          >
            <strong
              style={{
                display: "block",
                marginBottom: "8px",
                color: "#1E293B",
              }}
            >
              💬 Feedback dari AI:
            </strong>
            <div style={{ whiteSpace: "pre-wrap", color: "#334155" }}>
              {gradeResult.feedback}
            </div>
          </div>
          <div
            className={styles.attemptsInfo}
            style={{
              marginTop: "12px",
              fontSize: "0.875rem",
              color: "#64748B",
            }}
          >
            Percobaan terpakai: {attemptsUsed}/{maxAttempts}
          </div>
        </div>
      )}

      {/* Hint Section */}
      {gradeResult && gradeResult.score < 100 && !isMaxedOut && (
        <>
          {!hint && (
            <button
              onClick={handleGetHint}
              disabled={isLoadingHint}
              className={styles.hintButton}
              style={{ marginTop: "16px" }}
            >
              {isLoadingHint
                ? "⏳ Sebentar ya..."
                : "💡 Kasih Petunjuk Dong"}
            </button>
          )}
          {hint && (
            <div className={styles.hintPanel} style={{ marginTop: "16px" }}>
              <div className={styles.hintTitle}>💡 Petunjuk dari Kakak</div>
              <div className={styles.hintText}>{hint}</div>
              <button
                onClick={handleGetHint}
                disabled={isLoadingHint}
                style={{
                  marginTop: "12px",
                  background: "transparent",
                  border: "1px solid #D97706",
                  color: "#92400E",
                  padding: "6px 16px",
                  borderRadius: "6px",
                  fontSize: "0.8125rem",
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
        <div
          className={styles.successPanel}
          style={{
            marginTop: "24px",
            padding: "24px",
            backgroundColor: "#F0FDF4",
            borderRadius: "8px",
            border: "1px solid #BBF7D0",
            textAlign: "center",
          }}
        >
          <span
            style={{ fontSize: "3rem", display: "block", marginBottom: "12px" }}
          >
            🎉
          </span>
          <h3 style={{ color: "#166534", marginBottom: "8px" }}>Selamat!</h3>
          <p style={{ color: "#15803D", margin: 0 }}>
            Kamu telah menyelesaikan tantangan ini dengan skor terbaik{" "}
            {bestScore}/100.
            {bestScore < 100 &&
              !isMaxedOut &&
              " Kamu masih bisa mencoba untuk skor lebih tinggi!"}
          </p>
          {nextLessonId && <NextLessonButton lessonId={nextLessonId} />}
        </div>
      )}
    </div>
  );
}
