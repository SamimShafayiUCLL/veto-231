// How Veto READS a price. One row = one piece of HTML and what must be read from it, run through BOTH page readers: the static one
// (core/veto-html.js, in Node) and the live one (core/veto-sensor.js, in one headless Chrome or Edge). The two must agree.
// A wrong price destroys trust, so half of the rows are counter-cases: things that look alike and must not change.
// Every page below is invented; no site, brand or host names. Rows marked live: true depend on CSS, which only the live reader sees.
// Run: node --test test/price-reading.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { requireBrowser } from './browser-required.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const core = require(path.join(ROOT, 'core/veto-core.js'));
const { htmlToSnapshot } = require(path.join(ROOT, 'core/veto-html.js'));

const BUY = '<button>Buy now</button>';
const SUB = '<button>Subscribe</button>';
const month = (amount, currency = 'EUR') => [amount, currency, 'month'];
const once = (amount, currency = 'EUR') => [amount, currency, null];

// price: [amount, currency, period] | null      what the fine-print card calls the price
// total: number | null                          the "minimum you will pay"
// read:  [amounts]                              every amount the grammar finds in the page text
// packs: [prices]                               the game-money packs, smallest first
// cur:   the currency of the first amount in `read`
// cancel / contact: the X-ray's route and contact value (null = none)
// has:   words the page text must hold, verbatim
const ROWS = [
  // ---- 1. raised digits: two after a whole amount are cents, one (or after cents) is a footnote mark -----------------------
  { id: 'note-after-cents', h: '<p>€9.99<sup>1</sup> per month</p>' + SUB, price: month(9.99), read: [9.99], has: '€9.99¹' },
  { id: 'note-after-whole', h: '<p>€19<sup>1</sup> per month</p>' + SUB, price: month(19), read: [19], has: '€19¹' },
  { id: 'note-after-symbol', h: '<p>9,99 €<sup>1</sup> per month</p>' + SUB, price: month(9.99), read: [9.99] },
  { id: 'raised-cents', h: '<p>€19<sup>99</sup> per month</p>' + SUB, price: month(19.99), read: [19.99], has: '€19⁹⁹' },
  { id: 'raised-cents-symbol-after', lang: 'fr', h: '<p>19<sup>99</sup> € par mois</p><button>S’abonner</button>', price: month(19.99), read: [19.99] },
  { id: 'raised-cents-after-symbol', lang: 'fr', h: '<p>19 €<sup>99</sup> par mois</p><button>S’abonner</button>', price: month(19.99), read: [19.99] },
  { id: 'raised-euro-cents', lang: 'fr', h: '<p>19<sup>€99</sup> par mois</p><button>S’abonner</button>', price: month(19.99), read: [19.99] },
  { id: 'raised-cents-element', h: '<div><span class="p">€19<sup>99</sup></span><span>/month</span></div>' + SUB, price: month(19.99), read: [19.99] },
  { id: 'raised-cents-note', h: '<p>€19<sup>99</sup><sup>1</sup> per month</p>' + SUB, price: month(19.99), read: [19.99] },
  { id: 'note-link', h: '<p>€9.99<sup><a href="#n1">1</a></sup> per month</p>' + SUB, price: month(9.99), read: [9.99] },
  { id: 'note-bracket', h: '<p>€9.99<sup>1)</sup> per month</p>' + SUB, price: month(9.99), read: [9.99] },
  { id: 'css-raised-cents', live: true, h: '<p><span>€19<span style="vertical-align:super">99</span></span> per month</p>' + SUB, price: month(19.99), read: [19.99] },
  { id: 'css-small-cents-flex', live: true, h: '<div style="display:flex;align-items:flex-start;font-size:40px"><span>€19</span><span style="font-size:16px">99</span></div><p>per month</p>' + SUB, read: [19.99], price: month(19.99) },
  { id: 'css-small-cents-inline', live: true, h: '<p style="font-size:32px">€19<span style="font-size:14px">99</span> per month</p>' + SUB, price: month(19.99), read: [19.99] },
  { id: 'css-raised-note', live: true, h: '<p>€9.99<span style="vertical-align:super;font-size:10px">1</span> per month</p>' + SUB, price: month(9.99), read: [9.99] },
  // counter-cases
  { id: 'c-note12-link', h: '<p>€19<sup><a href="#fn12">12</a></sup> per month</p>' + SUB, price: month(19), read: [19] },
  { id: 'c-note12-spaced', h: '<p>€19 <sup>12</sup> per month</p>' + SUB, price: month(19), read: [19] },
  { id: 'c-note12-class', h: '<p>€19<sup class="footnote-ref">12</sup> per month</p>' + SUB, price: month(19), read: [19] },
  { id: 'c-note12-after-cents', h: '<p>€1.299,00<sup>12</sup></p>' + BUY, price: once(1299), read: [1299] },
  { id: 'c-star', h: '<p>€19<sup>*</sup> per month</p>' + SUB, price: month(19), read: [19] },
  { id: 'c-square-metre', h: '<p>25 m<sup>2</sup> voor € 850 per maand</p><button>Huren</button>', lang: 'nl', price: month(850), read: [850] },
  { id: 'c-h2o', h: '<p>H<sub>2</sub>O filter €12,50</p>' + BUY, price: once(12.5), read: [12.5], has: 'H2O' },
  { id: 'c-ordinals', h: '<p>1<sup>st</sup> and 2<sup>nd</sup> class: €15</p>' + BUY, price: once(15), read: [15], has: '1st and 2nd' },
  { id: 'c-small-label', h: '<p><span style="font-size:32px">€19</span> <span style="font-size:12px">per month</span></p>' + SUB, price: month(19), read: [19] },

  // ---- 2. the euro sign as decimal mark ---------------------------------------------------------------------------------
  { id: 'euro-mark-month', lang: 'fr', h: '<p>19 € 99 par mois</p><button>S’abonner</button>', price: month(19.99), read: [19.99] },
  { id: 'euro-mark-button', lang: 'fr', h: '<p>4 € 99</p><button>Ajouter au panier</button>', price: once(4.99), read: [4.99] },
  { id: 'euro-mark-nbsp', lang: 'fr', h: '<p>Prix : 4&nbsp;€&nbsp;99</p><button>Acheter</button>', price: once(4.99), read: [4.99] },
  { id: 'euro-three-boxes', lang: 'fr', h: '<div style="display:flex"><span>19</span><span>€</span><span>99</span></div><p>par mois</p><button>S’abonner</button>', read: [19.99], price: month(19.99) },
  { id: 'euro-three-blocks', lang: 'fr', h: '<div><div>19</div><div>€</div><div>99</div></div><button>Acheter</button>', price: once(19.99), read: [19.99] },
  // counter-cases
  { id: 'c-three-prices', h: '<p>10 € 15 € 20 €</p>', read: [10, 15, 20] },
  { id: 'c-price-gb', h: '<p>Pay 90 € 20 GB</p>', read: [90] },
  { id: 'c-two-symbol-first', h: '<p>€ 29 € 19</p>', read: [29, 19] },
  { id: 'c-qty-tickets', h: '<p>Buy 2 € 99 tickets</p>', read: [99] },
  { id: 'c-qty-bare', h: '<p>2 € 30</p>', read: [30] },
  { id: 'c-hours', h: '<p>Ticket 9 € 14 Std</p>', read: [9] },
  { id: 'c-term-before', lang: 'nl', h: '<p>24 maanden 19,99 € per maand</p><button>Bestellen</button>', price: month(19.99), read: [19.99], total: null },
  { id: 'c-times', h: '<p>2 x 4,99 €</p>', read: [4.99] },
  { id: 'c-three-for', h: '<p>3 for €10</p>', read: [10] },
  { id: 'c-cells-qty-symbol', lang: 'nl', h: '<table><tr><td>Zone</td><td>1</td><td>€ 50</td></tr></table>', read: [50] },
  { id: 'c-name-number', h: '<p><span>Family 4</span><span>€12</span></p>', read: [12] },

  // ---- 3. numbers of neighbouring cells and boxes are not thousands -------------------------------------------------------
  { id: 'cells-total', lang: 'nl', h: '<table><tr><td>Totaal</td><td>2</td><td>298,00 €</td></tr></table><button>Betalen</button>', price: once(298), read: [298] },
  { id: 'cells-extra', lang: 'nl', h: '<table><tr><td>Extra garantie</td><td>1</td><td>129,00 €</td></tr></table>', read: [129] },
  { id: 'cells-source-space', lang: 'nl', h: '<table>\n <tr>\n  <td>Totaal</td>\n  <td>2</td>\n  <td>278,00 €</td>\n </tr>\n</table>', read: [278] },
  { id: 'flex-items', h: '<div style="display:flex"><div>2</div><div>298,00 €</div></div>', read: [298] },
  { id: 'inline-own-elements', h: '<p><span>Item</span> <span>1</span> <span>129,00 €</span></p>', read: [129] },
  { id: 'inline-glued', h: '<p><span>1</span><span>129,00 €</span></p>', read: [129] },
  { id: 'list-items', h: '<ul><li>2</li><li>298 €</li></ul>', read: [298] },
  { id: 'line-break', h: '<p>Aantal 2<br>298,00 €</p>', read: [298] },
  { id: 'cells-three-digits', h: '<table><tr><td>3</td><td>100</td><td>coins</td></tr></table><p>€ 5</p>', read: [5] },
  // counter-cases: real thousands
  { id: 'c-thousands-space', h: '<p>2 298,00 €</p>', read: [2298] },
  { id: 'c-thousands-nbsp', h: '<p>2&nbsp;298,00&nbsp;€</p>', read: [2298] },
  { id: 'c-thousands-narrow', h: '<p>2&#8239;298,00 €</p>', read: [2298] },
  { id: 'c-thousands-tag-nbsp', h: '<p><b>2</b>&nbsp;298,00 €</p>', read: [2298] },
  { id: 'c-thousands-space-inside', h: '<p><span>2 </span><span>298,00 €</span></p>', read: [2298] },
  { id: 'c-thousands-split-cents', h: '<p><span>2 298</span><span>,00 €</span></p>', read: [2298] },
  { id: 'c-thousands-split-middle', h: '<p>2 <span>298</span>,00 €</p>', read: [2298] },
  { id: 'c-thousands-parts', lang: 'fr', h: '<p><span>2</span><span>&#8239;</span><span>298</span><span>,00</span><span>&nbsp;€</span></p>', read: [2298] },
  { id: 'c-german', lang: 'de', h: '<p>1.299,00 €</p><button>Kaufen</button>', price: once(1299), read: [1299] },
  { id: 'c-english', h: '<p>£1,299.00</p>' + BUY, price: once(1299, 'GBP'), read: [1299], cur: 'GBP' },
  { id: 'c-swiss', lang: 'de', h: '<p>CHF 1’299.–</p><button>Kaufen</button>', price: once(1299, 'CHF'), read: [1299], cur: 'CHF' },
  { id: 'c-phone', h: '<p>Call us on 02 123 45 67 or +32 470 123 456</p>', read: [] },
  { id: 'c-date', h: '<p>Offer of 31/12/2026, since 2019</p>', read: [] },

  // ---- 4. separate boxes are separate words ------------------------------------------------------------------------------
  { id: 'boxes-button', lang: 'fr', h: '<button><span style="display:inline-block">S’abonner</span><span style="display:inline-block">9,99 €</span></button>', has: 'S’abonner 9,99 €', read: [9.99] },
  { id: 'boxes-flex', lang: 'fr', h: '<button style="display:flex"><span>S’abonner</span><span>9,99 €</span></button>', has: 'S’abonner 9,99 €', read: [9.99] },
  { id: 'boxes-inline', h: '<p><span>Adulte</span><span>24 €</span></p>', has: 'Adulte 24 €', read: [24] },
  { id: 'c-split-word', h: '<p><span>Bu</span>y now for <span>$</span><span>90</span></p>', has: 'Buy now for $90', read: [90] },

  // ---- 5. a crossed-out price is never the price --------------------------------------------------------------------------
  { id: 'struck-s', h: '<p><s>€89,00</s> <b>€64,00</b></p><button>Add to cart</button>', price: once(64) },
  { id: 'struck-del', h: '<p><del>€89,00</del> €64,00</p><button>Add to cart</button>', price: once(64) },
  { id: 'struck-after', h: '<p>€64,00 <s>€89,00</s></p><button>Add to cart</button>', price: once(64) },
  { id: 'struck-style', h: '<p><span style="text-decoration:line-through">€89</span> <span>€64</span></p><button>Add to cart</button>', price: once(64) },
  { id: 'struck-apart', h: '<p><s>€89</s></p><p>Now only €64</p><button>Add to cart</button>', price: once(64) },
  { id: 'struck-css', live: true, h: '<style>.zz-old{text-decoration:line-through}</style><p><span class="zz-old">€89</span> <span>€64</span></p><button>Add to cart</button>', price: once(64) },
  { id: 'struck-only', h: '<p><s>€89</s> sold out</p><button>Add to cart</button>', price: null },
  { id: 'struck-button', h: '<button>Buy <s>€89</s> €64</button>', price: once(64) },
  { id: 'packs-s', h: '<ul><li>500 gems <s>€6.99</s> €4.99</li><li>1200 gems <s>€12.99</s> €9.99</li><li>2500 gems <s>€29.99</s> €19.99</li></ul>', packs: [4.99, 9.99, 19.99] },
  { id: 'packs-css', live: true, h: '<ul><li>500 gems <span style="text-decoration:line-through">€6.99</span> €4.99</li><li>1200 gems <span style="text-decoration:line-through">€12.99</span> €9.99</li></ul>', packs: [4.99, 9.99] },
  { id: 'packs-unmarked', h: '<ul><li>500 gems €6.99 €4.99</li><li>1200 gems €12.99 €9.99</li></ul>', packs: [4.99, 9.99] },
  { id: 'packs-struck-higher-second', h: '<ul><li>500 gems €4.99 <s>€6.99</s></li><li>1200 gems €9.99 <s>€12.99</s></li></ul>', packs: [4.99, 9.99] },
  // counter-cases
  { id: 'c-packs-plain', h: '<ul><li>500 gems €4.99</li><li>1200 gems €9.99</li></ul>', packs: [4.99, 9.99] },
  { id: 'c-struck-words', h: '<p><del>Out of stock</del> €64,00</p><button>Add to cart</button>', price: once(64) },
  { id: 'c-ins', h: '<p><ins>€64,00</ins></p><button>Add to cart</button>', price: once(64) },

  // ---- 6. introductory prices are added up in steps -----------------------------------------------------------------------
  { id: 'steps-first-months', h: '<p>€19.99/month for the first 6 months, then €49.99/month. Minimum term 24 months.</p>' + SUB, price: month(19.99), total: 1019.76 },
  { id: 'steps-from-month-de', lang: 'de', h: '<p>Pro Monat 19,99 €, ab dem 10. Monat 49,99 €. Mindestlaufzeit 24 Monate.</p><button>Bestellen</button>', price: month(19.99), total: 929.76 },
  { id: 'steps-from-month-bare', h: '<p>€19.99 per month. From month 10: 49.99. Minimum term 24 months.</p>' + SUB, price: month(19.99), total: 929.76 },
  { id: 'steps-after-nl', lang: 'nl', h: '<p>€ 19,99 per maand, na 6 maanden € 49,99 per maand. Minimale looptijd 24 maanden.</p><button>Bestellen</button>', price: month(19.99), total: 1019.76 },
  { id: 'steps-from-month-fr', lang: 'fr', h: '<p>19,99 € par mois, à partir du 13e mois 29,99 € par mois. Engagement de 24 mois.</p><button>S’abonner</button>', price: month(19.99), total: 599.76 },
  { id: 'steps-after-sentence', h: '<p>Only €19.99/month. After 6 months the price is €49.99/month. Minimum term 24 months.</p>' + SUB, price: month(19.99), total: 1019.76 },
  { id: 'steps-one-euro', h: '<p>€1 for the first month, then €12.99</p>' + SUB, price: month(1), total: null },
  { id: 'steps-one-euro-term', h: '<p>€1 for the first month, then €12.99 per month. Minimum term 12 months.</p>' + SUB, price: month(1), total: 143.89 },
  { id: 'steps-per-user', h: '<p>€8 per user / month</p>' + SUB, price: month(8) },
  { id: 'steps-unknown-length', h: '<p>€19.99 per month, then €49.99 per month. Minimum term 24 months.</p>' + SUB, price: month(19.99), total: null },
  { id: 'steps-rises', h: '<p>€19.99 per month. The price goes up to €49.99 per month. Minimum term 24 months.</p>' + SUB, price: month(19.99), total: null },
  { id: 'steps-unmarked', h: '<p>€19.99 per month. Later €49.99 per month. Minimum term 24 months.</p>' + SUB, price: month(19.99), total: null },
  // two plans, an add-on and an upgrade offer are no price change: the minimum stays
  { id: 'c-two-plans', h: '<p>Basic €5 per month. Pro €10 per month. Minimum term 12 months.</p>' + SUB, price: month(5), total: 60 },
  { id: 'c-add-on', h: '<p>Only €9.99 per month.</p><p>Add sports for €5 per month.</p><p>Minimum term 12 months.</p>' + SUB, price: month(9.99), total: 119.88 },
  { id: 'c-upgrade-offer', h: '<p>€9.99 per month. After 3 months you can upgrade to Premium for €14.99 per month. Minimum term 12 months.</p>' + SUB, price: month(9.99), total: 119.88 },
  // counter-cases
  { id: 'c-plain-term', h: '<p>€9.99 per month. Minimum term 12 months.</p>' + SUB, price: month(9.99), total: 119.88 },
  { id: 'c-for-term', h: '<p>€9.99/month for 12 months. Minimum term 12 months.</p>' + SUB, price: month(9.99), total: 119.88 },
  { id: 'c-after-cancel', h: '<p>€19.99 per month. After 12 months you can cancel every month. Minimum term 12 months.</p>' + SUB, price: month(19.99), total: 239.88 },
  { id: 'c-activation-fee', h: '<p>€9.99 per month. Then pay the activation fee of €49. Minimum term 12 months.</p>' + SUB, price: month(9.99), total: 119.88 },
  { id: 'c-zero-trial', h: '<p>Free for 30 days, then €9.99 per month</p><button>Start free trial</button>', price: month(9.99) },
  { id: 'c-zero-price-trial', h: '<p>€0.00 for 7 days, then €59.99 per year</p><button>Start free trial</button>', price: [59.99, 'EUR', 'year'] },
  { id: 'c-years', h: '<p>Since 2019. €9.99 per month, minimum term 12 months. Offer valid until 31/12/2026.</p>' + SUB, price: month(9.99), total: 119.88 },
  { id: 'c-two-periods', h: '<p>€9.99 per month or €99 per year. Minimum term 12 months.</p>' + SUB, price: month(9.99), total: 119.88 },

  // ---- 7. "kr" beside a number is money ----------------------------------------------------------------------------------
  { id: 'kr-sv', lang: 'sv', h: '<p>199 kr</p>' + BUY, price: once(199, 'SEK'), cur: 'SEK', read: [199] },
  { id: 'kr-da-grouped', lang: 'da', h: '<p>1 129 kr</p>' + BUY, price: once(1129, 'DKK'), cur: 'DKK', read: [1129] },
  { id: 'kr-nb-before', lang: 'nb', h: '<p>kr 129</p>' + BUY, price: once(129, 'NOK'), cur: 'NOK', read: [129] },
  { id: 'kr-is', lang: 'is', h: '<p>2.990 kr</p>' + BUY, price: once(2990, 'ISK'), cur: 'ISK', read: [2990] },
  { id: 'kr-unknown', h: '<p>199,- kr</p>' + BUY, price: once(199, 'XKR'), cur: 'XKR', read: [199] },
  { id: 'kr-colon', lang: 'sv', h: '<p>199:-</p>' + BUY, price: once(199, 'SEK'), cur: 'SEK', read: [199] },
  { id: 'kr-dot-before', lang: 'da', h: '<p>Pris: kr. 129</p>' + BUY, price: once(129, 'DKK'), cur: 'DKK', read: [129] },
  { id: 'kr-dot-after', lang: 'no', h: '<p>129 kr.</p>' + BUY, price: once(129, 'NOK'), cur: 'NOK', read: [129] },
  // counter-cases
  { id: 'c-kr-words', h: '<p>5 krachten, 12 kroketten, 3 krx, 2 króna-free days</p>', read: [] },
  { id: 'c-kr-abbrev', lang: 'da', h: '<p>Kr. Himmelfartsdag, se kr. afsnit om f.Kr. og 2 krav</p>', read: [] },
  { id: 'c-krakow', h: '<p>Office: 30 Kraków, floor 2</p>', read: [] },

  // ---- 8. without a buy button, only a real offer is a price --------------------------------------------------------------
  { id: 'c-delivery', h: '<h1>Garden news</h1><p>Home delivery for only €4.99</p>', price: null },
  { id: 'c-save-up-to', h: '<h1>Winter deals</h1><p>Save up to €50 on your next order</p>', price: null },
  { id: 'c-up-to-month', h: '<h1>Green energy</h1><p>Save up to €50 per month</p>', price: null },
  { id: 'c-from', h: '<h1>City trips</h1><p>Flights from €29</p>', price: null },
  { id: 'c-from-nl', lang: 'nl', h: '<h1>Stedentrips</h1><p>Vluchten vanaf € 29</p>', price: null },
  { id: 'c-per-minute', h: '<h1>Help line</h1><p>Calls cost €0.50 per minute</p>', price: null },
  { id: 'c-per-minute-fr', lang: 'fr', h: '<h1>Assistance</h1><p>Appel : 0,50 € par minute</p>', price: null },
  { id: 'c-liability', h: '<h1>Terms</h1><p>Our liability is limited to €500.</p>', price: null },
  { id: 'c-salary', h: '<h1>Warehouse worker: €2,400 per month</h1><p>Apply with your salary wishes.</p>', price: null },
  { id: 'c-salary-de', lang: 'de', h: '<h1>Lagerhelfer gesucht</h1><p>Gehalt: 2.400 € pro Monat</p>', price: null },
  { id: 'c-filter', h: '<h1>Shoes</h1><select><option>Under €20</option></select>', price: null },
  { id: 'price-no-button', h: '<h1>Trail shoe</h1><p>Price: €64</p>', price: once(64) },
  { id: 'price-alone', h: '<h1>Trail shoe</h1><p>€64,00</p>', price: once(64) },
  { id: 'price-period-no-button', h: '<h1>Premium</h1><p>€9.99 per month</p>', price: month(9.99) },
  { id: 'price-with-savings', h: '<p>€64</p><button>Add to cart</button><p>Save up to €10</p>', price: once(64) },
  { id: 'cancel-heading', h: '<h1>Cancel your subscription</h1><p>We are sorry to see you go.</p>', cancel: 'online' },
  { id: 'cancel-button', lang: 'nl', h: '<p>Jammer dat je vertrekt.</p><button>Abonnement opzeggen</button>', cancel: 'online' },
  { id: 'cancel-heading-fr', lang: 'fr', h: '<h1>Résilier mon abonnement</h1><p>Confirmez ci-dessous.</p>', cancel: 'online' },
  { id: 'cancel-heading-de', lang: 'de', h: '<h1>Vertrag kündigen</h1><p>Bitte bestätigen.</p>', cancel: 'online' },
  { id: 'c-cancel-anytime', h: '<h1>Cancel anytime</h1><p>Enjoy the show.</p>', cancel: null },
  { id: 'c-cancel-dialog', h: '<p>Delete this photo?</p><button>Cancel</button><button>Delete</button>', cancel: null },
  // a page that says it cannot be done online is no online route (and the check must end)
  { id: 'c-cancel-denied', h: '<h1>Cancel your membership</h1><p>This is not possible online.</p>', cancel: null },
  { id: 'c-cancel-denied-nl', lang: 'nl', h: '<p>Opzeggen kan niet online.</p>', cancel: null },
  { id: 'c-placeholder-mail', h: '<p>Sign up with your address, like name@example.com</p>', contact: null },
  { id: 'c-real-mail', lang: 'nl', h: '<p>Vragen? klantendienst@winkel.be</p>', contact: 'email' }
];

const URL_ = 'https://shop.example/x';
const round = (x) => Math.round(x * 100) / 100;
// The same summary of a report on both sides (run in Node for the static reader, sent as source to the page for the live one).
function summarise(snap, report, util) {
  const c = report.commitment;
  const found = util.findPrices(snap.text, snap);
  return {
    price: c.price ? [c.price.value.amount, c.price.value.currency, c.price.value.period || null] : null,
    total: report.minimumCost && report.minimumCost.total ? report.minimumCost.total.amount : null,
    read: found.map((p) => p.amount),
    cur: found.length ? found[0].currency : null,
    packs: report.gameMoney ? report.gameMoney.bundles.map((b) => b.price) : null,
    cancel: c.cancelPath ? c.cancelPath.value : null,
    contact: c.humanContact ? c.humanContact.value : null,
    verified: report.quotesVerified,
    text: snap.text
  };
}

function staticRead(row) {
  const snap = htmlToSnapshot('<!doctype html><html lang="' + (row.lang || 'en') + '"><body>' + row.h + '</body></html>', { url: URL_ });
  return summarise(snap, core.analyze(snap, { useTiny: false }), core.util);
}

function findBrowser() {
  const cands = [process.env.VETO_CHROME,
    'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'];
  return cands.find((p) => p && fs.existsSync(p)) || null;
}
const BROWSER = requireBrowser(findBrowser());

function liveReadAll() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-price-'));
  try {
    const body = `(function () {
var ROWS = ${JSON.stringify(ROWS.map((r) => ({ id: r.id, h: r.h, lang: r.lang || 'en' })))};
var summarise = ${summarise.toString()};
var out = {};
ROWS.forEach(function (row) {
  try {
    document.documentElement.setAttribute('lang', row.lang);
    document.body.querySelectorAll('main').forEach(function (m) { m.remove(); });
    var T = document.createElement('main'); document.body.appendChild(T); T.innerHTML = row.h;
    var snap = Veto.sensor.snapshot(T, { pageMarks: false, url: ${JSON.stringify(URL_)}, lang: row.lang });
    out[row.id] = summarise(snap, Veto.analyze(snap, { useTiny: false }), Veto.util);
  } catch (e) { out[row.id] = { error: String(e && e.stack || e) }; }
});
var pre = document.createElement('pre'); pre.id = 'veto-result'; pre.textContent = btoa(unescape(encodeURIComponent(JSON.stringify(out)))); document.body.appendChild(pre);
})();`;
    fs.writeFileSync(path.join(dir, 'page.js'), body);
    const scripts = ['core/veto-i18n.js', 'core/veto-core.js', 'core/veto-sensor.js'];
    fs.writeFileSync(path.join(dir, 'page.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>prices</title></head><body>' +
      scripts.map((s) => '<script src="' + pathToFileURL(path.join(ROOT, s)).href + '"></script>').join('') + '<script src="page.js"></script></body></html>');
    const r = spawnSync(BROWSER, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + path.join(dir, 'profile'),
      '--window-size=1100,1000', '--virtual-time-budget=60000', '--dump-dom', pathToFileURL(path.join(dir, 'page.html')).href], { encoding: 'utf8', timeout: 150000, maxBuffer: 64 * 1024 * 1024 });
    const m = /<pre id="veto-result"[^>]*>([^<]*)<\/pre>/.exec(r.stdout || '');
    assert.ok(m, 'the page produced no result (browser exit ' + r.status + ')\n' + String(r.stderr || '').slice(-400));
    return JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) { /* a profile file still held by the browser */ }
  }
}

const KEYS = ['price', 'total', 'read', 'cur', 'packs', 'cancel', 'contact'];
function problems(row, got) {
  if (got.error) return [got.error];
  const out = [];
  for (const k of KEYS) {
    if (!(k in row)) continue;
    const want = k === 'total' && row[k] !== null ? round(row[k]) : row[k];
    const have = k === 'total' && got[k] !== null ? round(got[k]) : got[k];
    if (JSON.stringify(have) !== JSON.stringify(want)) out.push(k + ': want ' + JSON.stringify(want) + ', got ' + JSON.stringify(have));
  }
  if (row.has && got.text.indexOf(row.has) < 0) out.push('text lacks ' + JSON.stringify(row.has) + ': ' + JSON.stringify(got.text));
  if (got.verified !== true) out.push('a quote is not verbatim');
  return out;
}
function failing(read, rows) {
  const bad = [];
  for (const row of rows) {
    let p;
    try { p = problems(row, read(row)); } catch (e) { p = [String(e && e.stack || e)]; }
    if (p.length) bad.push(row.id + ' :: ' + p.join(' | '));
  }
  return bad;
}
const report = (bad) => bad.length + ' rows fail\n' + bad.join('\n');

test('the table is large enough, ids are unique, and half of it is counter-cases or plain reading', () => {
  assert.ok(ROWS.length >= 60, String(ROWS.length));
  assert.equal(new Set(ROWS.map((r) => r.id)).size, ROWS.length, 'duplicate row id');
  assert.ok(ROWS.filter((r) => r.id.startsWith('c-')).length >= 30);
});

test('static reader: every row reads as the table says', () => {
  const bad = failing(staticRead, ROWS.filter((r) => !r.live));
  assert.equal(bad.length, 0, report(bad));
});

let LIVE = null;
const live = () => LIVE || (LIVE = liveReadAll());
const SKIP = BROWSER ? false : 'no Chrome or Edge found (set VETO_CHROME)';

test('live reader: every row reads as the table says', { skip: SKIP }, () => {
  const bad = failing((row) => live()[row.id], ROWS);
  assert.equal(bad.length, 0, report(bad));
});

test('the two readers agree on price, total, amounts, packs, route and contact', { skip: SKIP }, () => {
  const bad = [];
  for (const row of ROWS) {
    if (row.live) continue;
    const a = staticRead(row), b = live()[row.id];
    const diff = KEYS.filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
    if (diff.length) bad.push(row.id + ' :: ' + diff.map((k) => k + ' static ' + JSON.stringify(a[k]) + ' live ' + JSON.stringify(b[k])).join(' | '));
  }
  assert.equal(bad.length, 0, report(bad));
});
