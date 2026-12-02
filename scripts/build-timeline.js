// Builds data/llm-timeline.json: the major LLM releases from the leading AI providers over the
// last 12 months, each linked to its direct previous version with the measurable jump.
//
//   node scripts/build-timeline.js
//
// Facts (release date, context window, price) come from the OpenRouter catalog; the full model
// description comes from the model page (JSON-LD). Written comparisons ("jump") are kept once
// written; only entries without one are sent to Gemini (when GEMINI_API_KEY is set).
import fs from 'node:fs/promises';
import path from 'node:path';

const MONTHS_BACK = 12;
const OUT = path.resolve('data/llm-timeline.json');
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
const UA = { 'User-Agent': 'ai-databricks-daily-bot/1.0' };

// Each provider lists the model lines worth plotting. `line` decides which earlier model counts as
// the "previous version"; `fallback` is the line to look in when a line has no earlier model yet.
// The patterns accept any version number, so new generations are picked up without editing them.
// Returning null skips a model (image/audio/code-variant/size-variant models are not milestones).
// `size` marks releases that ship in several sizes: only the largest of a batch is plotted.
const line = (name, fallback = [], size = 0) => ({ line: name, fallback, size });

const PROVIDERS = [
  { key: 'openai', label: 'OpenAI', color: '#10a37f', prefixes: ['openai/'], classify(slug) {
    const oss = /^gpt-oss(?:-[\d.]+)?-(\d+)b$/.exec(slug);
    if (oss) return line('oss', [], +oss[1]);
    if (/codex|audio|image|chat|search|realtime|transcribe|tts|-pro$/.test(slug)) return null;
    const m = /^gpt-[\d.]+(?:-([a-z]+))?$/.exec(slug);
    if (!m) return null;
    const tier = !m[1] || m[1] === 'astra' ? 'core' : m[1];
    return line(tier, ['core']);
  } },
  { key: 'anthropic', label: 'Anthropic', color: '#d97757', prefixes: ['anthropic/'], classify(slug) {
    const m = /^claude-([a-z]+)-[\d.]+$/.exec(slug);
    return m ? line(m[1], ['opus', 'sonnet', 'haiku'].includes(m[1]) ? [] : ['opus']) : null;
  } },
  { key: 'google', label: 'Google', color: '#4285f4', prefixes: ['google/'], classify(slug) {
    if (/image|lyria|customtools|nano-banana|embed|tts|audio/.test(slug)) return null;
    const gemma = /^gemma-[\d.]+-(\d+)b(?:-a\d+b)?(?:-it)?$/.exec(slug);
    if (gemma) return line('gemma', [], +gemma[1]);
    if (!/^gemini-/.test(slug)) return null;
    if (/^gemini-omni/.test(slug)) return line('omni');
    if (/flash-lite/.test(slug)) return line('flash-lite');
    if (/flash/.test(slug)) return line('flash');
    if (/-pro(-|$)/.test(slug)) return line('pro');
    return /^gemini-[\d.]+-[a-z]+$/.test(slug) ? line('named', ['pro', 'flash']) : null;
  } },
  { key: 'meta', label: 'Meta', color: '#0a7cff', prefixes: ['meta/', 'meta-llama/'], classify(slug) {
    if (/contributor|guard/.test(slug)) return null;
    const muse = /^muse-([a-z]+(?:-open)?)(?:-[\d.]+)?(?:-\d+b)?$/.exec(slug);
    if (muse) return line(muse[1], muse[1].endsWith('-open') ? [muse[1].slice(0, -5)] : []);
    const llama = /^llama-[\d.]+-(?:(scout|maverick|behemoth)|(\d+)b-instruct)$/.exec(slug);
    return llama ? line(llama[1] || 'llama', [], +(llama[2] || 0)) : null;
  } },
  { key: 'x-ai', label: 'xAI', color: '#2b2b2b', prefixes: ['x-ai/'], classify(slug) {
    return /^grok-\d+(\.\d+)?$/.test(slug) ? line('grok') : null;
  } },
  { key: 'deepseek', label: 'DeepSeek', color: '#4d6bfe', prefixes: ['deepseek/'], classify(slug) {
    if (/vision|exp|distill|terminus/.test(slug)) return null;
    if (/^deepseek-r\d+(-\d{4})?$/.test(slug)) return line('reasoning');
    const m = /^deepseek-v[\d.]+(?:-(flash|pro))?(?:-\d{4})?$/.exec(slug);
    return m ? (m[1] ? line(m[1], ['chat']) : line('chat')) : null;
  } },
  { key: 'qwen', label: 'Alibaba Qwen', color: '#615cef', prefixes: ['qwen/'], classify(slug) {
    if (/^qwen[\d.]+-max(-prime|-\d{4})?$/.test(slug)) return line('flagship');
    const big = /^qwen[\d.]+-([\d.]+)(b|t)-a\d+b$/.exec(slug);
    if (big) return big[2] === 't' || +big[1] >= 300 ? line('flagship') : null;
    if (/^qwen[\d.]+-plus(-\d\d-\d\d)?$/.test(slug)) return line('plus');
    return /^qwen[\d.]+-flash(-\d\d-\d\d)?$/.test(slug) ? line('flash') : null;
  } },
  { key: 'mistralai', label: 'Mistral', color: '#fa520f', prefixes: ['mistralai/'], classify(slug) {
    const m = /^(mistral-(?:large|medium|small|ultra)|devstral|magistral)(?=-|$)/.exec(slug);
    return m ? line(m[1]) : null;
  } },
  { key: 'z-ai', label: 'Z.ai', color: '#2f5597', prefixes: ['z-ai/'], classify(slug) {
    const m = /^glm-[\d.]+(?:-(flash|turbo|prime|air))?$/.exec(slug);
    return m ? line(m[1] || 'core', ['core']) : null;
  } },
  { key: 'moonshotai', label: 'Moonshot Kimi', color: '#0f9d9a', prefixes: ['moonshotai/'], classify(slug) {
    const m = /^kimi-k[\d.]+(?:-(code|pro|thinking))?(?:-\d{4})?$/.exec(slug);
    return m ? line(m[1] === 'code' ? 'code' : 'core', ['core']) : null;
  } },
  { key: 'minimax', label: 'MiniMax', color: '#e5356b', prefixes: ['minimax/'], classify(slug) {
    const m = /^minimax-m[\d.]+(?:-(flash|pro))?$/.exec(slug);
    return m ? line(m[1] || 'core', ['core']) : null;
  } },
  { key: 'stepfun', label: 'StepFun', color: '#8b5cf6', prefixes: ['stepfun/'], classify(slug) {
    const m = /^step-[\d.]+(?:-(flash|preview))?$/.exec(slug);
    return m ? line(m[1] === 'flash' ? 'flash' : 'core', ['core']) : null;
  } },
  { key: 'cohere', label: 'Cohere', color: '#39594d', prefixes: ['cohere/'], classify(slug) {
    if (/vision|translate|embed|rerank/.test(slug)) return null;
    return /^command-[a-z](-plus|-reasoning)?(-\d\d-\d{4})?$/.test(slug) ? line('command') : null;
  } },
  { key: 'nvidia', label: 'NVIDIA', color: '#76b900', prefixes: ['nvidia/'], classify(slug) {
    const m = /^nemotron-[\d.]+-(nano|super|ultra|lightning)(?=-|$)/.exec(slug);
    return m ? line(m[1]) : null;
  } },
  { key: 'amazon', label: 'Amazon', color: '#ff9900', prefixes: ['amazon/'], classify(slug) {
    if (/^ergo(-|$)/.test(slug)) return line('ergo');
    const m = /^nova(?:-\d+)?-(micro|lite|pro|premier)(?=-|$)/.exec(slug);
    return m ? line(`nova-${m[1]}`) : null;
  } }
];

const isOpenWeight = (m) =>
  Boolean(m.hugging_face_id) || /\bopen[- ]weights?\b|\bopen[- ]source (model|llm)\b/i.test(m.description || '');

const fmtTokens = (n) => (!n ? null : n >= 1e6 ? `${+(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n));
const perM = (v) => { const n = Number(v) * 1e6; return Number.isFinite(n) && n > 0 ? +n.toFixed(3) : null; };
const iso = (sec) => new Date(sec * 1000).toISOString().slice(0, 10);
const cleanName = (n) => String(n || '').replace(/^[^:]+:\s*/, '').replace(/\s+\(?\d{4}-\d{2}-\d{2}\)?$/, '').trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fullDescription(id, fallback) {
  try {
    const res = await fetch(`https://openrouter.ai/${id}`, { headers: UA });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const html = await res.text();
    for (const m of html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)) {
      try {
        const j = JSON.parse(m[1]);
        if (j['@type'] === 'SoftwareApplication' && j.description && j.description.length > fallback.length) return j.description.trim();
      } catch { /* next block */ }
    }
  } catch (err) {
    console.warn(`  full description unavailable for ${id}: ${err.message}`);
  }
  return fallback;
}

function deltasOf(m, p) {
  if (!p) return null;
  return {
    daysSince: Math.round((Date.parse(m.releaseDate) - Date.parse(p.releaseDate)) / 864e5),
    context: { from: p.contextLength, to: m.contextLength },
    input: { from: p.inputPerM, to: m.inputPerM },
    output: { from: p.outputPerM, to: m.outputPerM }
  };
}

function specSentence(m, p) {
  const bits = [];
  const c = fmtTokens(m.contextLength), pc = fmtTokens(p.contextLength);
  if (c && pc) bits.push(c === pc ? `context unchanged at ${c}` : `context ${pc} to ${c}`);
  if (m.inputPerM && p.inputPerM) bits.push(m.inputPerM === p.inputPerM ? `input price unchanged at $${m.inputPerM}/M` : `input $${p.inputPerM} to $${m.inputPerM}/M`);
  if (m.outputPerM && p.outputPerM) bits.push(m.outputPerM === p.outputPerM ? `output price unchanged at $${m.outputPerM}/M` : `output $${p.outputPerM} to $${m.outputPerM}/M`);
  return bits.length ? bits.join('; ') + '.' : '';
}

async function geminiJump(m, p) {
  const prompt = `Compare a new AI model with its DIRECT previous version using ONLY the facts below. Do not invent numbers or benchmarks. In 2 sentences, state concretely what improved or changed (capabilities, speed, context, price, positioning). Return ONLY a JSON object: {"jump": "..."}.

NEW: ${m.name} (${m.releaseDate}). ${m.description}
PREVIOUS: ${p.name} (${p.releaseDate}). ${p.description}
Specs new: context ${m.contextLength}, $${m.inputPerM}/$${m.outputPerM} per 1M tokens. Specs previous: context ${p.contextLength}, $${p.inputPerM}/$${p.outputPerM}.`;
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_API_KEY },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.2 } })
  });
  if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
  const data = await res.json();
  return String(JSON.parse(data.candidates?.[0]?.content?.parts?.[0]?.text || '{}').jump || '').trim();
}

async function main() {
  let existing = { models: [] };
  try { existing = JSON.parse(await fs.readFile(OUT, 'utf8')); } catch { /* first run */ }
  const cache = new Map((existing.models || []).map((m) => [m.id, m]));

  const res = await fetch('https://openrouter.ai/api/v1/models', { headers: UA });
  if (!res.ok) throw new Error(`OpenRouter HTTP ${res.status}`);
  const catalog = (await res.json()).data.filter((m) => typeof m.created === 'number' && !m.id.includes(':'));

  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - MONTHS_BACK);
  const cutoffSec = Math.floor(cutoff.getTime() / 1000);

  // Every classified model (including ones older than the window, so a model can still point at its predecessor).
  const all = [];
  for (const prov of PROVIDERS) {
    for (const m of catalog) {
      const prefix = prov.prefixes.find((p) => m.id.startsWith(p));
      if (!prefix) continue;
      const c = prov.classify(m.id.slice(prefix.length));
      if (!c) continue;
      all.push({
        id: m.id, provider: prov.key, line: c.line, fallback: c.fallback, size: c.size, created: m.created,
        access: isOpenWeight(m) ? 'open' : 'closed',
        name: cleanName(m.name), releaseDate: iso(m.created), shortDescription: String(m.description || '').replace(/<[^>]+>/g, '').trim(),
        contextLength: m.context_length || null, inputPerM: perM(m.pricing?.prompt), outputPerM: perM(m.pricing?.completion)
      });
    }
  }
  // Of several sizes released within two weeks of each other, keep only the largest.
  const outsized = new Set(all.filter((m) => m.size && all.some((o) =>
    o.provider === m.provider && o.line === m.line && o.size > m.size && Math.abs(o.created - m.created) < 14 * 86400)));
  all.splice(0, all.length, ...all.filter((m) => !outsized.has(m)));
  all.sort((a, b) => a.created - b.created);

  const picked = all.filter((m) => m.created >= cutoffSec);
  console.log(`${picked.length} timeline models across ${new Set(picked.map((m) => m.provider)).size} providers`);

  const models = [];
  for (const m of picked) {
    const before = all.filter((x) => x.provider === m.provider && x.created < m.created);
    const prev = [...before].reverse().find((x) => x.line === m.line)
      || m.fallback.map((l) => [...before].reverse().find((x) => x.line === l)).find(Boolean) || null;

    const old = cache.get(m.id) || {};
    const description = old.description && old.descriptionFull ? old.description : await fullDescription(m.id, m.shortDescription);
    const entry = {
      id: m.id, provider: m.provider, line: m.line, access: m.access, name: m.name, releaseDate: m.releaseDate, description,
      descriptionFull: description.length > m.shortDescription.length || !!old.descriptionFull,
      contextLength: m.contextLength, inputPerM: m.inputPerM, outputPerM: m.outputPerM,
      previous: prev ? { id: prev.id, name: prev.name, releaseDate: prev.releaseDate } : null,
      // A saved comparison is only valid while it refers to the same predecessor.
      jump: (old.previous?.id || null) === (prev?.id || null) ? old.jump || '' : '', summary: old.summary || ''
    };
    entry.deltas = deltasOf(entry, prev);
    models.push({ entry, prev });
    if (!old.description) await sleep(150);
  }

  // Write missing comparisons with Gemini when a key is available; otherwise keep the specs-only fallback in the UI.
  const byId = new Map(models.map(({ entry }) => [entry.id, entry]));
  for (const { entry, prev } of models) {
    if (entry.jump || !prev || !GEMINI_API_KEY) continue;
    const p = byId.get(prev.id) || { ...prev, description: '' };
    try {
      entry.jump = await geminiJump(entry, { ...p, description: p.description || all.find((x) => x.id === prev.id)?.shortDescription || '', contextLength: p.contextLength ?? prev.contextLength, inputPerM: p.inputPerM ?? prev.inputPerM, outputPerM: p.outputPerM ?? prev.outputPerM });
      await sleep(1500);
    } catch (err) {
      console.warn(`  comparison skipped for ${entry.id}: ${err.message}`);
    }
  }
  for (const { entry, prev } of models) {
    if (!entry.summary) entry.summary = (entry.description.match(/^.*?[.!?](?=\s|$)/) || [entry.description])[0].slice(0, 220);
    if (!entry.jump && prev) entry.jumpIsSpecsOnly = true; else delete entry.jumpIsSpecsOnly;
  }

  const out = {
    generatedAt: new Date().toISOString(),
    windowMonths: MONTHS_BACK,
    providers: PROVIDERS.map(({ key, label, color }) => ({ key, label, color })).filter((p) => models.some(({ entry }) => entry.provider === p.key)),
    models: models.map(({ entry }) => entry).sort((a, b) => a.releaseDate.localeCompare(b.releaseDate) || a.id.localeCompare(b.id))
  };
  await fs.writeFile(OUT, JSON.stringify(out, null, 2) + '\n', 'utf8');
  console.log(`Wrote ${out.models.length} models to ${path.relative(process.cwd(), OUT)}`);
}

main().catch((err) => { console.error(err); process.exit(1); });
