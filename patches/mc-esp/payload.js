// ==============================================================================
// 3. Multiple Choice Instant AI & Passage Auto-ESP (with RECHECK button)
// ==============================================================================
(function() {
  if (window.__acellusMcSolverInjected) return;
  window.__acellusMcSolverInjected = true;

  console.log("%c[Acellus-Zero] Multiple Choice Auto-ESP Activated", "color: #00ff66; font-weight: bold; font-size: 13px;");

  let lastQuestionKey = null;
  let isSolving = false;
  let answeredQuestions = new Set();
  let solveId = 0;

  const cleanText = (html) => {
    if (!html) return "";
    return html
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/p>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&#039;|&apos;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/\s+/g, " ")
      .trim();
  };

  const evaluateMath = (text) => {
    if (!text) return null;
    const clean = text
      .replace(/&times;/gi, "x")
      .replace(/&divide;/gi, "/")
      .replace(/[×✕]/g, "x")
      .replace(/[÷]/g, "/")
      .replace(/[–—−]/g, "-")
      .replace(/,/g, "")
      .replace(/\s+/g, " ")
      .trim();

    const cleanNum = (n) => {
      if (!isFinite(n)) return null;
      const rounded = Math.round(n * 1e8) / 1e8;
      const s = rounded.toFixed(8);
      return s.includes(".") ? s.replace(/\.?0+$/, "") : s;
    };

    const subFrom = clean.match(/subtract\s+(-?\d+(?:\.\d+)?)\s+from\s+(-?\d+(?:\.\d+)?)/i);
    if (subFrom) {
      const a = parseFloat(subFrom[1]), b = parseFloat(subFrom[2]);
      if (!isNaN(a) && !isNaN(b)) return cleanNum(b - a);
    }

    const pct = clean.match(/(-?\d+(?:\.\d+)?)\s*%\s*(?:of)\s*(-?\d+(?:\.\d+)?)/i);
    if (pct) {
      const p = parseFloat(pct[1]), total = parseFloat(pct[2]);
      if (!isNaN(p) && !isNaN(total)) return cleanNum((p / 100) * total);
    }

    const exp = clean.match(/(-?\d+(?:\.\d+)?)\s*\^\s*(\d+)/);
    if (exp) {
      const base = parseFloat(exp[1]), pwr = parseInt(exp[2], 10);
      if (!isNaN(base) && !isNaN(pwr) && pwr <= 10) return cleanNum(Math.pow(base, pwr));
    }

    const multBy = clean.match(/(?:multiply|product\s+of)\s+(-?\d+(?:\.\d+)?)\s+(?:by|and)\s+(-?\d+(?:\.\d+)?)/i);
    if (multBy) {
      const a = parseFloat(multBy[1]), b = parseFloat(multBy[2]);
      if (!isNaN(a) && !isNaN(b)) return cleanNum(a * b);
    }

    const divBy = clean.match(/(?:divide)\s+(-?\d+(?:\.\d+)?)\s+(?:by)\s+(-?\d+(?:\.\d+)?)/i);
    if (divBy) {
      const a = parseFloat(divBy[1]), b = parseFloat(divBy[2]);
      if (!isNaN(a) && !isNaN(b) && b !== 0) return cleanNum(a / b);
    }

    const bin = clean.match(/(-?\d+(?:\.\d+)?)\s*([x*+\-\/])\s*(-?\d+(?:\.\d+)?)/i);
    if (bin) {
      const a = parseFloat(bin[1]);
      const op = bin[2].toLowerCase();
      const b = parseFloat(bin[3]);
      if (!isNaN(a) && !isNaN(b)) {
        if (op === "x" || op === "*") return cleanNum(a * b);
        if (op === "+") return cleanNum(a + b);
        if (op === "-") return cleanNum(a - b);
        if (op === "/" && b !== 0) return cleanNum(a / b);
      }
    }

    return null;
  };

  const showRateLimitBanner = (msg) => {
    let banner = document.querySelector(".acellus-ratelimit-banner");
    if (!banner) {
      banner = document.createElement("div");
      banner.className = "acellus-ratelimit-banner";
      banner.style.cssText = [
        "position:fixed",
        "top:16px",
        "right:16px",
        "z-index:999999",
        "background:#111",
        "color:#ff3333",
        "border:2px solid #ff3333",
        "box-shadow:0 0 16px rgba(255,51,51,0.6)",
        "font-size:11px",
        "font-weight:bold",
        "font-family:monospace",
        "padding:5px 12px",
        "border-radius:6px",
        "pointer-events:none",
        "white-space:nowrap",
        "letter-spacing:0.5px"
      ].join(";");
      document.body.appendChild(banner);
    }
    banner.textContent = msg || "API RATE LIMITED (Groq 429)";
  };

  const removeRateLimitBanner = () => {
    document.querySelectorAll(".acellus-ratelimit-banner").forEach(el => el.remove());
  };

  const isRateLimitedResponse = (status, data) => {
    if (status === 429) return true;
    if (data?.error) {
      const msg = typeof data.error === "string" ? data.error : (data.error.message || data.error.code || "");
      if (/rate[_\s-]?limit|too many requests|429/i.test(msg)) return true;
    }
    return false;
  };

  const clearHighlight = () => {
    document.querySelectorAll(".acellus-mc-badge").forEach(el => el.remove());
    document.querySelectorAll(".acellus-mc-highlight, button[data-answer]").forEach(el => {
      el.classList.remove("acellus-mc-highlight");
      el.style.border = "";
      el.style.boxShadow = "";
      el.style.background = "";
      el.style.transition = "";
    });
    window.__mcNextAction = null;
  };

  const findActiveProblem = () => {
    const container = document.querySelector('[data-current-work="true"]') || document.body;
    const allBtns = Array.from(container.querySelectorAll('button[data-answer]'))
      .filter(b => !b.closest('[data-next-work="true"]'));
    if (allBtns.length === 0) return null;

    // Filter out buttons that Acellus has disabled after a wrong click
    const activeBtns = allBtns.filter(b => b.getAttribute('data-disabled') !== 'true' && !b.disabled);
    const usableBtns = activeBtns.length > 0 ? activeBtns : allBtns;

    const visibleBtns = usableBtns.filter(b => b.offsetParent !== null && b.offsetWidth > 0 && b.offsetHeight > 0);
    const btns = visibleBtns.length > 0 ? visibleBtns : usableBtns;

    // 1. Walk React Fiber to find problem object 'p'
    let p = null;
    const allEls = [container, ...container.querySelectorAll('*')];
    for (const el of allEls) {
      const k = el && Object.keys(el).find(x => x.startsWith('__reactFiber$'));
      if (!k) continue;
      let curr = el[k];
      while (curr) {
        if (curr.memoizedProps?.work?.p) {
          p = curr.memoizedProps.work.p;
          break;
        }
        let dep = curr.dependencies?.firstContext;
        while (dep) {
          if (dep.memoizedValue?.work?.p) {
            p = dep.memoizedValue.work.p;
            break;
          }
          dep = dep.next;
        }
        if (p) break;
        curr = curr.return;
      }
      if (p) break;
    }

    // 2. Extract Question Text: prefer questionHtml / questionText from Fiber
    let qText = "";
    if (p) {
      qText = cleanText(p.questionHtml) || cleanText(p.questionText) || cleanText(p.questionImageAlt) || "";
    }
    if (!qText) {
      const clone = container.cloneNode(true);
      clone.querySelectorAll('button[data-answer], header, footer, [class*="TabHeader"]').forEach(e => e.remove());
      const rawText = clone.innerText || "";
      qText = rawText.replace(/Choose the correct answer\.?/i, "").replace(/\bSkip\b/i, "").trim().slice(0, 500);
    }
    if (!qText) return null;

    const refText = p?.referenceHtml ? cleanText(p.referenceHtml) : "";

    // 3. Extract Choices: Map each button letter to clean option text
    const choiceMap = new Map();
    btns.forEach(b => {
      const letter = b.getAttribute("data-answer")?.toLowerCase();
      if (!letter) return;

      if (!choiceMap.has(letter)) {
        const upper = letter.toUpperCase();
        let optText = "";
        if (p) {
          optText = cleanText(p["option" + upper + "Text"]) ||
                    cleanText(p["option" + upper + "Html"]) ||
                    cleanText(p["option" + upper + "ImageAlt"]) || "";
        }
        if (!optText) {
          optText = b.innerText.trim();
        }

        choiceMap.set(letter, {
          letter,
          text: optText,
          btns: [b]
        });
      } else {
        choiceMap.get(letter).btns.push(b);
      }
    });

    const choices = Array.from(choiceMap.values());
    if (choices.length === 0) return null;
    if (choices.every(c => !c.text)) return null;

    const probId = p?.problemStepID ? ("ID_" + p.problemStepID) : "";
    const key = (probId || qText) + "||" + choices.map(c => c.letter + ":" + c.text).join("|");
    return { qText, refText, choices, key };
  };

  const highlightAnswer = (letter, choices, info) => {
    clearHighlight();
    const target = choices.find(c => c.letter === letter.toLowerCase());
    if (target && target.btns) {
      const isLogic = info?.source === "Logic";
      const borderColor = isLogic ? "#00e5ff" : "#00ff66";
      const glowColor = isLogic ? "rgba(0, 229, 255, 0.3)" : "rgba(0, 255, 100, 0.25)";
      const accuracy = info?.accuracy || (isLogic ? 100 : 98);
      const badgeText = `${isLogic ? "LOGIC" : "AI"} ${accuracy}%`;

      target.btns.forEach(btn => {
        btn.classList.add("acellus-mc-highlight");
        btn.style.setProperty("border", `3px solid ${borderColor}`, "important");
        btn.style.setProperty("box-shadow", `0 0 20px ${borderColor}`, "important");
        btn.style.setProperty("background", glowColor, "important");
        btn.style.setProperty("transition", "all 0.25s ease", "important");
        btn.style.setProperty("position", "relative", "important");

        const badge = document.createElement("div");
        badge.className = "acellus-mc-badge";
        badge.style.cssText = [
          "position:absolute",
          "right:10px",
          "top:50%",
          "transform:translateY(-50%)",
          "z-index:99999",
          "background:#111",
          `color:${borderColor}`,
          `border:1.5px solid ${borderColor}`,
          "font-size:11px",
          "font-weight:bold",
          "font-family:monospace",
          "padding:3px 8px",
          "border-radius:6px",
          "box-shadow:0 2px 10px rgba(0,0,0,0.7)",
          "pointer-events:none",
          "white-space:nowrap",
          "letter-spacing:0.5px"
        ].join(";");
        badge.textContent = badgeText;
        btn.appendChild(badge);
      });

      window.__mcNextAction = () => {
        if (lastQuestionKey) answeredQuestions.add(lastQuestionKey);
        const primary = target.btns.find(b => b.offsetParent !== null) || target.btns[0];
        if (primary) primary.click();
      };
    }
  };

  const parseLetterAndConfidence = (content) => {
    if (!content) return null;
    const str = content.trim();

    // 1. Look for explicit Answer line: e.g. "Answer: B [98%]" or "Answer: B"
    const mAns = str.match(/Answer:\s*([a-d])(?:\s*\[?\(?(\d{1,3})%?\]?\)?)?/i);
    if (mAns) {
      const acc = mAns[2] ? parseInt(mAns[2], 10) : 98;
      return { letter: mAns[1].toLowerCase(), accuracy: Math.min(acc, 100) };
    }

    // 2. Look for Choice/Option/Correct: B
    const mChoice = str.match(/(?:choice|option|correct)[:\s*]+(?:\()?([a-d])(?:\b|\))/i);
    if (mChoice) {
      const mAcc = str.match(/(\d{1,3})%/);
      const acc = mAcc ? parseInt(mAcc[1], 10) : 95;
      return { letter: mChoice[1].toLowerCase(), accuracy: Math.min(acc, 100) };
    }

    // 3. Isolated letter on its own line: e.g. "\nB\n" or "^B$"
    const mLine = str.match(/^[ \t]*([a-d])[ \t]*$/im);
    if (mLine) {
      const mAcc = str.match(/(\d{1,3})%/);
      const acc = mAcc ? parseInt(mAcc[1], 10) : 92;
      return { letter: mLine[1].toLowerCase(), accuracy: Math.min(acc, 100) };
    }

    // 4. Bracketed/Parenthesized letter: (B) or [B]
    const mBracket = str.match(/[(\[]([a-d])[)\]]/i);
    if (mBracket) {
      const mAcc = str.match(/(\d{1,3})%/);
      const acc = mAcc ? parseInt(mAcc[1], 10) : 90;
      return { letter: mBracket[1].toLowerCase(), accuracy: Math.min(acc, 100) };
    }

    // 5. Letter in final line/tail of output
    const lines = str.split("\n").filter(Boolean);
    if (lines.length > 0) {
      const mTail = lines[lines.length - 1].match(/\b([a-d])\b/i);
      if (mTail) {
        const mAcc = str.match(/(\d{1,3})%/);
        const acc = mAcc ? parseInt(mAcc[1], 10) : 88;
        return { letter: mTail[1].toLowerCase(), accuracy: Math.min(acc, 100) };
      }
    }

    return null;
  };

  const solve = async (isRecheck = false) => {
    if (isSolving && !isRecheck) {
      // Detect question transition while a solve is in flight — invalidates the stale Groq call
      const tp = findActiveProblem();
      if (lastQuestionKey !== null && (!tp || tp.key !== lastQuestionKey)) {
        clearHighlight(); lastQuestionKey = null; solveId++; isSolving = false;
      }
      return;
    }
    const prob = findActiveProblem();

    if (!prob) {
      if (lastQuestionKey !== null) {
        clearHighlight();
        lastQuestionKey = null;
      }
      return;
    }

    if (!isRecheck && answeredQuestions.has(prob.key)) return;

    if (prob.key !== lastQuestionKey || isRecheck) {
      if (answeredQuestions.size > 200) answeredQuestions.clear();
      clearHighlight();
      lastQuestionKey = prob.key;
    } else {
      if (document.querySelector(".acellus-mc-highlight")) return;
    }

    isSolving = true;
    const myId = ++solveId;

    try {
      // 1. Deterministic Logic: Math evaluation matching a choice
      const mathResult = evaluateMath(prob.qText);
      if (mathResult !== null) {
        const match = prob.choices.find(c => {
          const t = c.text.replace(/,/g, "").trim();
          return t === mathResult || parseFloat(t) === parseFloat(mathResult);
        });
        if (match) {
          removeRateLimitBanner();
          highlightAnswer(match.letter, prob.choices, { source: "Logic", accuracy: 100 });
          return;
        }
      }

      // 2. Deterministic Logic: Reading passage exact unique match
      if (prob.refText && prob.refText.length > 25) {
        const passageLower = prob.refText.toLowerCase();
        const matches = prob.choices.filter(c => {
          const t = c.text.toLowerCase().trim();
          return t.length >= 4 && passageLower.includes(t);
        });
        if (matches.length === 1) {
          removeRateLimitBanner();
          highlightAnswer(matches[0].letter, prob.choices, { source: "Logic", accuracy: 98 });
          return;
        }
      }

      // Check global rate limit cooldown
      if (window.__acellusRateLimitedUntil && Date.now() < window.__acellusRateLimitedUntil) {
        showRateLimitBanner("API RATE LIMITED (Groq 429)");
        return;
      }

      // 3. AI Solver (Groq)
      const apiKey = window.__GROQ_KEY || localStorage.getItem("acellus_groq_key") || "";
      if (!apiKey) return;

      const recheckInstruction = isRecheck ? " (RECHECK: Carefully reconsider, eliminate distractors, and verify step-by-step)" : "";
      const prompt = (prob.refText ? "Context / Reading Passage:\n" + prob.refText + "\n\n" : "") +
                     "Question:\n" + prob.qText + "\n\n" +
                     "Choices:\n" + prob.choices.map(c => c.letter.toUpperCase() + ") " + (c.text || "[Image]")).join("\n") + "\n\n" +
                     "Reason carefully" + recheckInstruction + ", then output on the last line ONLY:\nAnswer: <Letter> [Confidence%]";

      const res = await fetch("/groq-solve?k=" + encodeURIComponent(apiKey) + "&p=" + encodeURIComponent(prompt));
      let data = null;
      try { data = await res.json(); } catch(err) {}

      // Discard if the question changed while we were waiting
      if (solveId !== myId) return;

      if (isRateLimitedResponse(res.status, data)) {
        window.__acellusRateLimitedUntil = Date.now() + 25000;
        showRateLimitBanner("API RATE LIMITED (Groq 429)");
        setTimeout(() => {
          if (Date.now() >= window.__acellusRateLimitedUntil) removeRateLimitBanner();
        }, 25000);
        return;
      }

      if (!res.ok || !data) {
        setTimeout(() => { if (lastQuestionKey === prob.key) lastQuestionKey = null; }, 3000);
        return;
      }

      removeRateLimitBanner();
      const rawAns = data.choices?.[0]?.message?.content || "";
      const parsed = parseLetterAndConfidence(rawAns);

      if (parsed?.letter) {
        highlightAnswer(parsed.letter, prob.choices, { source: "AI", accuracy: parsed.accuracy });
      }
    } catch(e) {
      console.warn("[Acellus-Zero] MC Solve error:", e);
      setTimeout(() => { if (lastQuestionKey === prob.key) lastQuestionKey = null; }, 3000);
    } finally {
      if (solveId === myId) isSolving = false;
    }
  };

  // Lock answer when user clicks any option button, and immediately
  // invalidate any in-flight Groq call so it can't land on the next question.
  document.addEventListener("click", (e) => {
    if (e.target.closest("button[data-answer]") && lastQuestionKey) {
      answeredQuestions.add(lastQuestionKey);
      solveId++;
    }
  }, true);

  // Manual Recheck Trigger
  window.__acellusRecheck = async () => {
    console.log("[Acellus-Zero] Recheck button tapped");
    const btn = document.getElementById("acellus-recheck-btn");
    if (btn) {
      btn.textContent = "Checking...";
      btn.style.opacity = "0.7";
      btn.style.pointerEvents = "none";
    }

    solveId++; // invalidate any in-flight Groq call before resetting lock
    clearHighlight();
    lastQuestionKey = null;
    answeredQuestions.clear();
    isSolving = false;

    if (typeof window.__acellusTextInputRecheck === "function") {
      window.__acellusTextInputRecheck();
    }

    try {
      await solve(true);
    } catch(e) {
      console.warn("[Acellus-Zero] Recheck failed:", e);
    } finally {
      if (btn) {
        btn.textContent = "RECHECK";
        btn.style.opacity = "1";
        btn.style.pointerEvents = "auto";
      }
    }
  };

  // Ensure Floating "RECHECK" button is on screen
  const ensureRecheckButton = () => {
    let btn = document.getElementById("acellus-recheck-btn");
    if (!btn) {
      btn = document.createElement("button");
      btn.id = "acellus-recheck-btn";
      btn.textContent = "RECHECK";
      btn.style.cssText = [
        "position:fixed",
        "bottom:24px",
        "left:24px",
        "z-index:999999",
        "background:rgba(15,15,15,0.92)",
        "color:#00e5ff",
        "border:2px solid #00e5ff",
        "box-shadow:0 0 16px rgba(0,229,255,0.45)",
        "font-size:12px",
        "font-weight:bold",
        "font-family:monospace",
        "padding:8px 18px",
        "border-radius:20px",
        "cursor:pointer",
        "letter-spacing:1px",
        "transition:all 0.15s ease",
        "backdrop-filter:blur(6px)",
        "-webkit-backdrop-filter:blur(6px)",
        "user-select:none"
      ].join(";");

      btn.addEventListener("mouseenter", () => { btn.style.transform = "scale(1.06)"; });
      btn.addEventListener("mouseleave", () => { btn.style.transform = ""; });
      btn.addEventListener("touchstart", () => { btn.style.transform = "scale(0.96)"; }, { passive: true });
      btn.addEventListener("touchend", () => { btn.style.transform = ""; }, { passive: true });
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        window.__acellusRecheck();
      });

      document.body.appendChild(btn);
    }

    const hasWork = document.querySelector('button[data-answer], input[name="answer"], input[name="answer2"]');
    btn.style.display = hasWork ? "block" : "none";
  };

  setInterval(ensureRecheckButton, 500);
  setInterval(() => solve(false), 350);

  // Global Keybinds: Space = auto-answer, R = recheck
  window.addEventListener("keydown", (e) => {
    const activeTag = document.activeElement?.tagName;
    if (activeTag === "INPUT" || activeTag === "TEXTAREA") return;

    if (e.code === "Space" && window.__mcNextAction) {
      e.preventDefault();
      window.__mcNextAction();
    } else if (e.key === "r" || e.key === "R") {
      e.preventDefault();
      window.__acellusRecheck();
    }
  });
})();
