/**
 * "Die Woche vor der Woche" (Julian 1.12., test of idea #5 from the be-unreasonable run): the Sunday briefing told
 * as a short story that walks through the coming week in order, so clashes, open places and things to bring show
 * up where they happen. Text only, worked out from the briefing on the phone. It names what is open and never says
 * who should take it (product rule).
 */
import type { Briefing } from './briefing';
import type { CalEvent } from '../state/types';
import { WD_LONG, weekday, hm } from './dates';
import { persons } from '../theme';
import { tx } from '../i18n/lang';

const at = (e: CalEvent) => (e.allDay ? '' : tx(` um ${hm(e.start)}`, ` at ${hm(e.start)}`));
const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ${tx('und', 'and')} ${xs[xs.length - 1]}`);

export function weekStory(b: Briefing): string[] {
  const out: string[] = [];
  const busy = b.days.filter((d) => d.events.length);
  if (!busy.length) return [tx('Die Woche ist noch frei.', 'The week is still free.')];

  const first = busy[0];
  const lead = first.events[0];
  out.push(tx(
    `Los geht es ${WD_LONG[weekday(first.date)]} mit ${lead.title}${at(lead)}.`,
    `It starts on ${WD_LONG[weekday(first.date)]} with ${lead.title}${at(lead)}.`,
  ));

  const top = [...busy].sort((a, z) => z.events.length - a.events.length)[0];
  if (top.events.length >= 3) {
    const names = list(top.events.slice(0, 3).map((e) => e.title));
    const wd = WD_LONG[weekday(top.date)];
    out.push(top.date === first.date
      ? tx(`Gleich der erste Tag ist der volle: ${names}.`, `The first day is already the full one: ${names}.`)
      : tx(`Der volle Tag ist ${wd}: ${names}.`, `The full day is ${wd}: ${names}.`));
  }

  // Walk the week in order; each day says only what needs a thought.
  for (const d of b.days) {
    const wd = WD_LONG[weekday(d.date)];
    for (const c of b.clashes.filter((x) => x.a.date === d.date)) {
      out.push(tx(
        `${wd}${at(c.b)} wird es eng: ${persons[c.who].name} hat ${c.a.title} und ${c.b.title} gleichzeitig.`,
        `${wd}${at(c.b)} gets tight: ${persons[c.who].name} has ${c.a.title} and ${c.b.title} at once.`,
      ));
    }
    for (const e of b.unassigned.filter((x) => x.date === d.date)) {
      out.push(tx(`${wd}: ${e.title}${at(e)}, noch ist niemand eingetragen.`, `${wd}: ${e.title}${at(e)}, nobody is down for it yet.`));
    }
    for (const e of d.events) {
      if (e.date !== d.date) continue;
      const open = (e.bring ?? []).filter((x) => !x.done).map((x) => x.t);
      if (!open.length) continue;
      // Long lists (the Bürgeramt) stay short in the story; the Termin itself has all of it.
      const shown = open.every((t) => t.length <= 30) && open.length <= 3
        ? list(open)
        : tx(`${open.length} Dinge (Liste im Termin)`, `${open.length} things (list in the event)`);
      out.push(tx(`Für ${e.title} am ${wd}: ${shown} mitnehmen.`, `For ${e.title} on ${wd}: bring ${shown}.`));
    }
    for (const e of b.noTime.filter((x) => x.date === d.date)) {
      out.push(tx(`${e.title} am ${wd} hat noch keine Uhrzeit.`, `${e.title} on ${wd} has no time yet.`));
    }
  }

  for (const x of b.due.slice(0, 2)) {
    out.push(tx(`Bald dran für ${x.kidName}: ${x.title} (${x.window}).`, `Coming up for ${x.kidName}: ${x.title} (${x.window}).`));
  }

  const free = b.days.filter((d) => !d.events.length && weekday(d.date) >= 1 && weekday(d.date) <= 5).map((d) => WD_LONG[weekday(d.date)]);
  if (free.length && free.length < 5) out.push(tx(`${list(free)} ${free.length === 1 ? 'ist' : 'sind'} noch ganz frei.`, `${list(free)} ${free.length === 1 ? 'is' : 'are'} still completely free.`));

  if (!b.clashes.length && !b.unassigned.length && !b.noTime.length) out.push(tx('Sonst ist alles verteilt.', 'Everything else is sorted.'));
  return out;
}
