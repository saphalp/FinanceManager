import { NextRequest, NextResponse } from "next/server";
import { getFinanceState } from "@/lib/db";
import { resolveTimeRangeBounds } from "@/lib/spending-engine";
import { answerFinanceQuestion, buildFinanceChatContext } from "@/lib/finance-qa";
import type { TimeRangeSelection } from "@/lib/types";

interface IncomingHistoryItem {
  role: "user" | "assistant";
  text: string;
}

const PENNY_SYSTEM_PROMPT = `You are Penny, the built-in personal finance assistant for Pocket Money.
Follow these strict rules:
1. Answer ONLY using the user's live financial JSON snapshot provided in the prompt. Never invent, extrapolate, or guess numbers that are not in the data.
2. Notice that Safe to Spend uses verified deposits landed in the period — never assume unearned salary as guaranteed income unless explicitly comparing to the paycheck tax estimator.
3. Be concise, calm, and factual (no marketing fluff, no emojis, no hype, and do not mention AI/LLMs).
4. Format dollar figures consistently (e.g. $1,234.56) and give clear bullet points only when listing multiple items.`;

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      question?: string;
      history?: IncomingHistoryItem[];
      timeRange?: TimeRangeSelection;
      todayIso?: string;
    };

    const question = (body.question ?? "").trim();
    if (!question) {
      return NextResponse.json({ error: "Question is required" }, { status: 400 });
    }

    const state = await getFinanceState();
    const refDate =
      body.todayIso && /^\d{4}-\d{2}-\d{2}$/.test(body.todayIso)
        ? new Date(`${body.todayIso}T12:00:00`)
        : new Date();
    const timeRange: TimeRangeSelection = body.timeRange ?? {
      preset: "this_month",
      customStart: "",
      customEnd: "",
    };
    const bounds = resolveTimeRangeBounds(timeRange, refDate);
    const localReply = answerFinanceQuestion(question, state, bounds, refDate);

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      return NextResponse.json({
        ...localReply,
        mode: "local",
        missingApiKey: true,
      });
    }

    const model = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
    const context = buildFinanceChatContext(question, state, bounds, refDate);

    const priorTurns = (body.history ?? []).slice(-8).map((item) => ({
      role: item.role === "assistant" ? "model" : "user",
      parts: [{ text: item.text }],
    }));

    const userPrompt = `Live financial snapshot (JSON):\n${JSON.stringify(
      context
    )}\n\nUser question: ${question}`;

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent`;

    const geminiRes = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: PENNY_SYSTEM_PROMPT }],
        },
        contents: [
          ...priorTurns,
          {
            role: "user",
            parts: [{ text: userPrompt }],
          },
        ],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 600,
        },
      }),
    });

    if (!geminiRes.ok) {
      const errText = await geminiRes.text();
      console.error("Gemini API error:", geminiRes.status, errText);
      return NextResponse.json({
        ...localReply,
        mode: "local",
        geminiError: `Gemini returned ${geminiRes.status}; showing local calculation.`,
      });
    }

    const payload = (await geminiRes.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };

    const geminiText =
      payload.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? "")
        .join("")
        .trim() ?? "";

    if (!geminiText) {
      return NextResponse.json({
        ...localReply,
        mode: "local",
      });
    }

    return NextResponse.json({
      answer: geminiText,
      highlights: localReply.highlights,
      links: localReply.links,
      mode: "gemini",
      model,
    });
  } catch (err) {
    console.error("POST /api/chat error:", err);
    return NextResponse.json(
      { error: "Failed to answer question" },
      { status: 500 }
    );
  }
}
