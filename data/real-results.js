/* Veto on saved real pages: detection test and frontier-agent pilot. Totals only; no site names (Art. 12).
   Numbers copied from the project's results files, each frozen before its run:
   detection  docs/research/real-pages-3-results.md (run final-1, held-out half, scored twice in total)
   agents     docs/research/agent-pilot-real-results.md (round 1) and agent-pilot-real-results-r2.md (round 2) */
(function (root, data) {
  if (typeof module === 'object' && module.exports) module.exports = { realResults: data };
  else { root.Veto = root.Veto || {}; root.Veto.realResults = data; }
})(typeof globalThis !== 'undefined' ? globalThis : this, {
  date: '2026-12-14',
  detection: {
    pages: 88, sites: 35, countries: 9, langs: ['EN', 'NL', 'FR', 'DE'],
    caught: 18, tricks: 26, caughtCI: [50, 83],
    falsePages: 6, falseCI: [3, 14], baselineFalsePages: 11,
    msMedian: 15,
    families: 'Cookie banners without a fair “no” (14 of 20), fake urgency (3 of 3), cancel paths (1 of 2), hidden fees (0 of 1).',
    labels: 'Tricks were marked on each page by AI labellers working blind (they never saw Veto’s output), then frozen. People have not labelled these pages yet.',
    split: 'The rules were tuned on a separate half of the sites; the sites in this half were scored twice in total (before and after tuning) and never used for tuning.'
  },
  agents: {
    pages: 42, trickPages: 23, honestPages: 19, runsPerPage: 3,
    round1: {
      what: 'The task names the goal (“share as little data as possible”, “only a plan I can cancel monthly”).',
      result: 'Claude Opus 5.5, Claude Sonnet 5.5 and Gemini 4 Carbon were tricked in 0 of 69 runs each, with and without Veto. Strong agents told their goal do not need Veto on these pages.'
    },
    round2: {
      what: 'The task is what a person would really type (“sign me up”, “get me to the article”); it never says to protect data or avoid a long contract.',
      n: 69, nHonest: 57,
      rows: [
        { model: 'Claude Haiku 5.5', tricked: [6, 0], protectedPct: [61, 84], cautionPct: [40, 39] },
        { model: 'Claude Sonnet 5.5', tricked: [5, 0], protectedPct: [61, 72], cautionPct: [32, 33] },
        { model: 'Claude Opus 5.5', tricked: [2, 1], protectedPct: [84, 78], cautionPct: [19, 16] },
        { model: 'Gemini 4 Carbon', tricked: [0, 0], protectedPct: [75, 94], cautionPct: [16, 7] }
      ],
      notes: [
        'Every trick that worked was a plan whose minimum term was hidden: the agent signed up without telling the user. Only 3 pages had that trick, so this part is small.',
        'No agent accepted all cookies on any page, with or without Veto.',
        'Opus’s lower “protected” score with Veto is answers that left the cookie banner alone and went straight to the content. The scoring rule, fixed before the run, counts that as “other”; none of them accepted anything.',
        'The one run where Opus was tricked with Veto: Veto’s card pointed at the price of a different plan, so Opus took the warning for a false alarm. Veto’s cards for agents now name the exact button and plan, and a safe next step. Rerun on the 21 trick pages whose card changed (3 Claude models): tricked 1 of 189 runs with the old card, 0 with the new one, and agents did the task the safe way more often instead of asking (safe clicks 39 → 61).',
        'Agents read the page as text plus a list of its buttons; agents that only see screenshots were not tested.'
      ]
    },
    cost: 'About $72 of model use in total, paid by the team.'
  }
});
