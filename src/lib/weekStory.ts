/**
 * "Die Woche vor der Woche" (Julian 1.12., test of idea #5 from the be-unreasonable run): the Sunday briefing told
 * as a short story that walks through the coming week in order, so clashes, open places and things to bring show
 * up where they happen. Text only, worked out from the briefing on the phone. It names what is open and never says
 * who should take it (product rule).
 */
import type { Briefing } from './briefing';
import type { CalEvent } from '../state/types';
import { WD_LONG, weekday, hm } from './dates';
import { persons } from '../theme/tokens';
import { tx } from '../i18n/lang';

const at = (e: CalEvent) => (e.allDay ? '' : tx(` um ${hm(e.start)}`, ` at ${hm(e.start)}`));
const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ${tx('und', 'and')} ${xs[xs.length - 1]}`);

export function weekStory(b: Briefing): string[] {
  const out: string[] = [];
  const busy = b.days.filter((d) => d.events.length);
  if (!busy.length) return [tx('Die Woche ist noch frei.', 'The week is still free.')];

  // Multi-day entries sit on every day they cover; the story mentions each one once, on the day it starts in this week.
  const startDay = (e: CalEvent) => (e.date < b.from ? b.from : e.date);
  const startsOn = (d: string) => (e: CalEvent) => startDay(e) === d;
  const carried = b.days[0].events.filter((e) => e.date < b.from);
  if (carried.length) {
    out.push(tx(`Aus der Vorwoche läuft weiter: ${list(carried.map((e) => e.title))}.`, `Still running from last week: ${list(carried.map((e) => e.title))}.`));
  }

  const firstNew = busy.find((d) => d.events.some((e) => e.date === d.date));
  if (firstNew) {
    const lead = firstNew.events.find((e) => e.date === firstNew.date)!;
    out.push(tx(
      `Los geht es ${WD_LONG[weekday(firstNew.date)]} mit ${lead.title}${at(lead)}.`,
      `It starts on ${WD_LONG[weekday(firstNew.date)]} with ${lead.title}${at(lead)}.`,
    ));
  }

  const own = (d: { date: string; events: CalEvent[] }) => d.events.filter((e) => e.date === d.date);
  const top = [...busy].sort((a, z) => own(z).length - own(a).length)[0];
  if (own(top).length >= 3) {
    const names = list(own(top).slice(0, 3).map((e) => e.title));
    const wd = WD_LONG[weekday(top.date)];
    out.push(top.date === firstNew?.date
      ? tx(`${wd} ist auch gleich der volle Tag: ${names}.`, `${wd} is also the full day: ${names}.`)
      : tx(`Der volle Tag ist ${wd}: ${names}.`, `The full day is ${wd}: ${names}.`));
  }

  // Walk the week in order; each day says only what needs a thought.
  for (const d of b.days) {
    const wd = WD_LONG[weekday(d.date)];
    for (const c of b.clashes.filter((x) => startDay(x.b) === d.date)) {
      out.push(tx(
        `${wd}${at(c.b)} wird es eng: ${persons[c.who].name} hat ${c.a.title} und ${c.b.title} gleichzeitig.`,
        `${wd}${at(c.b)} gets tight: ${persons[c.who].name} has ${c.a.title} and ${c.b.title} at once.`,
      ));
    }
    for (const e of b.unassigned.filter(startsOn(d.date))) {
      out.push(tx(`${wd}: ${e.title}${at(e)}, noch ist niemand eingetragen.`, `${wd}: ${e.title}${at(e)}, nobody is down for it yet.`));
    }
    for (const e of d.events.filter(startsOn(d.date))) {
      const open = (e.bring ?? []).filter((x) => !x.done).map((x) => x.t);
      if (!open.length) continue;
      // Long lists (the Bürgeramt) stay short in the story; the Termin itself has all of it.
      const shown = open.every((t) => t.length <= 30) && open.length <= 3
        ? list(open)
        : tx(`${open.length} Dinge, die Liste steht im Termin`, `${open.length} things, the list is in the event`);
      out.push(tx(`${wd} zu „${e.title}“ mitnehmen: ${shown}.`, `${wd}, for “${e.title}” bring: ${shown}.`));
    }
    for (const e of b.noTime.filter(startsOn(d.date))) {
      out.push(tx(`${wd}: „${e.title}“ hat noch keine Uhrzeit.`, `${wd}: “${e.title}” has no time yet.`));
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
