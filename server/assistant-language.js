import { z } from "zod";
import { detectBookingAnalytics } from "./booking-analytics.js";

// A bounded semantic representation. Neither a model nor a client can supply SQL or an identity.
const intents = ["search", "status", "analytics", "locate", "info", "help", "chat", "book", "cancel", "bookings", "navigate", "admin", "clarify"];
const topics = ["availability", "booked", "never-booked", "analytics", "occupied", "unavailable", "maintenance", "all-status", "counts", "floors", "facilities", "entrance", "outdoors", "booking", "cancel", "check-in", "booking-problem", "navigation", "floor-switch", "capabilities", "identity", "greeting", "thanks", "study", "general"];
export const representation = z.object({
  intent: z.enum(intents), topic: z.enum(topics), floor: z.number().int().min(1).max(99).nullable(),
  table: z.string().regex(/^T\d{1,4}$/).nullable(), seat: z.number().int().min(1).max(999).nullable(),
  count: z.number().int().min(1).max(100).nullable(), together: z.boolean(), consecutive: z.boolean(),
  maximum: z.boolean(), preference: z.enum(["entrance", "away-entrance", "screen", "outdoors", "unrecorded"]).nullable(),
  ordinal: z.number().int().min(1).max(100).nullable(), refer: z.boolean(),
});
export const contextSchema = z.object({ floor: z.number().int().min(3).max(4).nullable().optional(),
  table: z.string().max(100).nullable().optional(), seat: z.string().max(120).nullable().optional(),
  lastSearch: representation.pick({topic:true,count:true,together:true,consecutive:true,maximum:true,preference:true})
    .extend({intent:z.enum(["search","status"])}).optional(),
  results: z.array(z.object({ table: z.string().max(100), seat: z.string().max(120).nullable(), floor: z.number().int().min(3).max(4) })).max(1000).optional(),
  chat: z.array(z.object({ question:z.string().max(500), answer:z.string().max(4000) })).max(4).optional(),
});
const numbers = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const ordinalWords = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5 };
const aliases = { ppl: "people", persons: "people", places: "seats", place: "seat", free: "available", vacent: "vacant", bkng: "booking", bkd: "booked", libary: "library" };
const vocabulary = ["available", "availability", "vacant", "booked", "booking", "bookings", "occupied", "unavailable", "maintenance", "seats", "table", "tables", "floor", "entrance", "cancel", "navigate", "directions", "booking", "together", "consecutive", "people", "library", "outdoor", "please", "show", "find", "where", "help"];
function edits(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j-1]+1, prev[j]+1, prev[j-1]+(a[i-1] === b[j-1] ? 0 : 1));
    prev = next;
  }
  return prev[b.length];
}
export function normalizeQuestion(text) {
  return text.toLowerCase().replace(/[’‘]/g, "'").replace(/\b[a-z]+\b/g, word => {
    if (aliases[word]) return aliases[word];
    if (word.length < 5 || vocabulary.includes(word)) return word;
    const close = [...new Set(vocabulary)].filter(w => Math.abs(w.length-word.length) <= 1 && edits(word,w) === 1);
    return close.length === 1 ? close[0] : word;
  }).replace(/\s+/g, " ").trim();
}
export function interpretLocally(text) {
  const q = normalizeQuestion(text);
  const floorMatch = q.match(/\b(?:floor\s*(\d+)|(\d+)(?:st|nd|rd|th)?\s*floor|(first|second|third|fourth|fifth)\s*floor)\b/)
    || q.match(/\b(?:in|on)\s+(?:the\s+)?(\d+|third|fourth)(?:st|nd|rd|th)?\s*\??$/);
  const floor = floorMatch ? Number(floorMatch[1] || floorMatch[2]) || ordinalWords[floorMatch[3] || floorMatch[1]] || null : null;
  const tableMatch = q.match(/\bt\s*(\d{1,4})(?=\b|[-_])/);
  const seatMatch = q.match(/\b(?:seat\s*|s)(\d{1,3})\b/);
  const quantity = q.match(/\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:(?:available|free|consecutive|adjacent|sequential)\s+)*(?:seats?|people)\b/)
    || q.match(/\btable\s+(?:for|of)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/);
  const count = quantity ? (/^\d+$/.test(quantity[1]) ? Number(quantity[1]) : numbers[quantity[1]]) : null;
  const ord = q.match(/\b(first|second|third|fourth|fifth|\d+(?:st|nd|rd|th))\s+(?:one|seat|table|result)\b/);
  const ordinal = ord ? ordinalWords[ord[1]] || parseInt(ord[1],10) : null;
  const preference = /\b(away from|far from) (?:the )?entrance\b/.test(q) ? "away-entrance"
    : /\b(near|by|close to) (?:the )?entrance\b/.test(q) ? "entrance"
    : /\b(monitor|screen|display)\b/.test(q) ? "screen" : /\b(outdoor|patio|outside)\b/.test(q) ? "outdoors"
    : /\b(window|charging|socket)\b/.test(q) ? "unrecorded" : null;
  const questionHow = /\b(how|why|what happens|what if|don't understand|do not understand|confused)\b/.test(q);
  let intent = "clarify", topic = "general";
  if (detectBookingAnalytics(text)) { intent = "analytics"; topic = "analytics"; }
  else if (/\b(seats?|tables?|places?|ones?|s\d+|t\d+)\b/.test(q) && /\b(never\s+(?:been\s+)?(?:booked|reserved|used)|(?:zero|no|without|no previous)\s+(?:booking|bookings|reservation|reservations)(?:\s+history)?|(?:not|haven't|hasn't)\s+ever\s+(?:been\s+)?(?:booked|reserved))\b/.test(q)) { intent = "status"; topic = "never-booked"; }
  else if (/\b(hash table|database table|periodic table|table in sql|table in python)\b/.test(q) && !/\b(seatspace|library|booking|floor)\b/.test(q)) { intent = "chat"; topic = "general"; }
  else if (/\b(add|move|deactivate|remove)\b/.test(q) && /\b(seats?|tables?)\b|\bt\d+\b/.test(q)) intent = "admin";
  else if (questionHow && /\b(cancel|cancellation)\b/.test(q)) { intent = "help"; topic = "cancel"; }
  else if (questionHow && /\b(miss|check.?in|late|grace)\b/.test(q)) { intent = "help"; topic = "check-in"; }
  else if (questionHow && /\b(booking|book|reserve|reservation)\b/.test(q)) { intent = "help"; topic = /\bwhy\b/.test(q) ? "booking-problem" : "booking"; }
  else if (questionHow && /\b(switch|change|select|choose)\b/.test(q) && /\bfloors?\b/.test(q)) { intent = "help"; topic = "floor-switch"; }
  else if (questionHow && /\b(navigate|directions|route|reach)\b/.test(q)) { intent = "help"; topic = "navigation"; }
  else if (/\b(thank|thanks|thank you)\b/.test(q)) { intent = "chat"; topic = "thanks"; }
  else if (/^(hello|hi|hey|good (morning|afternoon|evening))[!., ]*$/.test(q)) { intent = "chat"; topic = "greeting"; }
  else if (/\b(what can you do|can you help|how does seatspace|how does this work|what is seatspace)\b/.test(q) || /^help me[!.? ]*$/.test(q)) { intent = "help"; topic = "capabilities"; }
  else if (floor && /\b(what about|how about|and on)\b/.test(q)) { intent = "search"; topic = "availability"; }
  else if (/\b(what(?:'s| is) your name|who (?:are|r) you|what are you|your identity)\b/.test(q)) { intent = "chat"; topic = "identity"; }
  else if (/\b(cancel|cancellation)\b/.test(q)) intent = "cancel";
  else if (/\b(navigate|directions|route|take me|reach my)\b/.test(q) || /\bwhere(?:'s| is) my (?:booked )?seat\b/.test(q)) { intent = "navigate"; topic = "navigation"; }
  else if (/\bcan i book another (?:seat|booking)\b/.test(q)) { intent = "help"; topic = "booking-problem"; }
  else if (/\b(?:my|mine)\b/.test(q) && /\b(bookings?|reservations?|booked)\b/.test(q)) intent = "bookings";
  else if (/\b(book|reserve)\b/.test(q)) intent = "book";
  else if (/\b(booked|occupied|unavailable|maintenance|not available)\b/.test(q)) {
    intent = "status"; topic = /\b(available and booked|booked and available)\b/.test(q) ? "all-status" : /\bmaintenance\b/.test(q) ? "maintenance" : /\b(unavailable|not available)\b/.test(q) ? "unavailable" : /\boccupied\b/.test(q) ? "occupied" : "booked";
  }
  else if (/\b(how many|number of|which floor|count)\b/.test(q) && /\bavailable\b/.test(q) && /\b(seats?|places?)\b/.test(q)) { intent = "status"; topic = "availability"; }
  else if (/\b(how many floors?|which floors|floors? available)\b/.test(q)) { intent = "info"; topic = "floors"; }
  else if (/\b(how many|number of|difference|more seats|count)\b/.test(q) && /\b(seats?|tables?|floors?|library)\b/.test(q)) { intent = "info"; topic = "counts"; }
  else if (/\b(where|location)\b/.test(q) && tableMatch) intent = "locate";
  else if (/\b(where)\b/.test(q) && /\bentrance\b/.test(q)) { intent = "info"; topic = "entrance"; }
  else if (/\b(where|which|show)\b/.test(q) && /\b(outdoor|patio)\b/.test(q) && /\b(seating|areas?)\b/.test(q)) { intent = "info"; topic = "outdoors"; }
  else if (/\b(facilities|amenities)\b/.test(q)) { intent = "info"; topic = "facilities"; }
  else if (/\b(confused|choosing a seat)\b/.test(q)) { intent = "help"; topic = "booking"; }
  else if (/\b(study|studying)\b/.test(q) && !/\b(seats?|table|available)\b/.test(q)) { intent = "chat"; topic = "study"; }
  else if (/\b(seat|seats|table|tables|people|available|vacant|together|sit|sit together)\b/.test(q) || ordinal || /\b(more options|another one|same floor|that one|this one|show me it)\b/.test(q)) { intent = "search"; topic = "availability"; }
  else if (!/\b(seatspace|library|booking|reservation|floor|seat|table|chair)\b/.test(q)) { intent = "chat"; topic = "general"; }
  const refer = !!ordinal || /\b(it|that one|there|same floor|another one|more options|this one|which table has the most)\b/.test(q);
  return { intent, topic, floor, table: tableMatch ? `T${tableMatch[1]}` : null, seat: seatMatch ? Number(seatMatch[1]) : null,
    count: count ?? null, together: count > 1 || /\b(together|same table|one table)\b/.test(q),
    consecutive: /\b(consecutive|adjacent|sequential)\b/.test(q), maximum: /\b(maximum|most|largest)\b/.test(q),
    preference, ordinal, refer };
}

export function resolveReferences(parsed, context = {}, text = "") {
  const p = { ...parsed };
  if (p.floor && context.lastSearch && /\b(what about|how about|and)\b/i.test(text)) {
    return {parsed:{...p,...context.lastSearch,floor:p.floor,table:null,seat:null,refer:false}};
  }
  if (p.intent === "chat") return { parsed:p };
  if (!p.refer) return { parsed: p };
  if (!context.floor && !context.table && !context.seat && !context.results?.length
      && /\b(it|that one|this one|there|same floor|another one|more options)\b/i.test(text))
    return { clarification: "Which seat, table or floor do you mean? Search first or specify it in your question." };
  if (/\b(another one|more options)\b/i.test(text)) {
    if (context.floor && !p.floor) p.floor=context.floor;
    return { parsed:p, exclude:context.results || [] };
  }
  if (p.ordinal) {
    const item = context.results?.[p.ordinal - 1];
    if (!item) return { clarification: "Which result do you mean? Choose one of the results shown or search again." };
    return { parsed: p, selection: item };
  }
  if (context.floor && !p.floor) p.floor = context.floor;
  if (["search", "status"].includes(p.intent) && !p.maximum && /\b(it|that one|this one|there)\b/i.test(text) && (context.seat || context.table))
    return { parsed:p, selection:{ floor:context.floor, table:context.table, seat:context.seat } };
  if (["book", "locate"].includes(p.intent) && (context.seat || context.table))
    return { parsed: p, selection: { floor: context.floor, table: context.table, seat: context.seat } };
  if (["book", "locate"].includes(p.intent)) return { clarification: "Which seat or table do you mean? Select a result first." };
  return { parsed: p };
}
