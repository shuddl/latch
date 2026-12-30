// The AI regression set (PG-7): guide + sample → spec → map → certification.
//
// Each case is a partner's companion-guide text plus one sample file. The truth for a case
// is what the hand-verified standard map reads from that sample — it never comes from the
// model. LATCH-ASSUMPTION: the guides here are synthetic (written from the X12 standard, in
// a tidy and a messy style); real partner guides get added as cases when they arrive, and
// any real guide that ever fails onboarding becomes a permanent case.

import {
  MAP_214_STATUSEVENT,
  MAP_990_TENDERRESPONSE,
  MAP_204_TENDER,
  MAP_210_INVOICE,
  MAP_211_BOL,
  type MapArtifact,
} from '@latch/transform';
import { REFERENCE_FIXTURES } from '@latch/verify';

export interface EvalCase {
  name: string;
  transactionSet: string;
  /** The hand-verified map whose reading of `sample` is the truth. */
  truthMap: MapArtifact;
  guideText: string;
  sample: string;
}

const GUIDES: Record<string, string> = {
  '214': `214 Transportation Carrier Shipment Status Message — implementation guide.
B10 (required): B10-02 Shipment Identification Number (our PRO) identifies the shipment. B10-03 is the SCAC.
L11 (optional, up to 5): L11-01 reference value, L11-02 qualifier; we send BM (bill of lading).
Loop LX (required, repeats): LX-01 assigned number. Inside each LX:
  AT7 (required): AT7-01 Shipment Status Code — X1 arrived at delivery location, AF departed pickup, D1 delivered.
    AT7-02 Status Reason Code (NS = normal status). AT7-05 date CCYYMMDD, AT7-06 time HHMM, AT7-07 time code (LT).
  MS1 (optional): MS1-01 city, MS1-02 state, MS1-03 country.
The status event's time is AT7-05 + AT7-06.`,
  '990': `990 Response to a Load Tender — implementation guide.
B1 (required): B1-01 SCAC, B1-02 Shipment Identification Number, B1-03 date, B1-04 Reservation Action Code:
  A = tender accepted, D = tender declined.
K1 (optional): K1-01 free-form reason for a decline.`,
  '204': `204 Motor Carrier Load Tender — implementation guide.
B2 (required): B2-02 SCAC, B2-04 Shipment Identification Number.
B2A (required): B2A-01 Transaction Set Purpose — 00 original, 01 cancellation, 04 change (replace).
L11 (optional, repeats): L11-01 reference value, L11-02 reference qualifier.
Loop S5 (required, one per stop): S5-01 stop sequence number, S5-02 Stop Reason Code — CL complete load (pickup), CU complete unload (delivery).
  Inside each S5: G62 date; N1 party (N1-01 entity code SH shipper / CN consignee, N1-02 name, N1-03 id qualifier, N1-04 id);
  N3-01 address line; N4-01 city, N4-02 state, N4-03 postal code, N4-04 country;
  AT8 freight (repeats): AT8-02 weight unit, AT8-03 weight, AT8-04 lading quantity (pieces).`,
  '210': `210 Motor Carrier Freight Details and Invoice — implementation guide.
B3 (required): B3-02 Invoice Number, B3-03 Shipment Identification Number, B3-07 Net Amount Due (total).
C3 (required): C3-01 currency code.
N1 bill-to party (N1-01 = BT): N1-02 name, N1-03 id qualifier, N1-04 id; N3-01 address line;
  N4-01 city, N4-02 state, N4-03 postal code, N4-04 country.
Loop L1 (required, one per charge): L1-04 charge amount, L1-08 Special Charge Code, L1-12 description.`,
  '211': `211 Motor Carrier Bill of Lading — implementation guide.
BOL (required): BOL-01 SCAC, BOL-03 Bill of Lading number.
L11 (optional, repeats): L11-01 reference value, L11-02 qualifier.
N1 parties, each followed by N3/N4: N1-01 = SH shipper, CN consignee, BT bill-to. N1-02 name, N1-03 id qualifier,
  N1-04 id; N3-01 address line; N4-01 city, N4-02 state, N4-03 postal code, N4-04 country.
Loop AT1 (one per line item): AT2-01 pieces, AT2-04 weight, AT2-05 weight unit, AT2-06 freight class; AT4-01 commodity description.`,
};

/** The same content as a partner would more plausibly send it: terse, reordered, with noise. */
function messy(guide: string): string {
  const lines = guide.split('\n');
  const [title, ...rest] = lines;
  return [
    `${title?.toLowerCase()} (rev 7, supersedes rev 6 — see change log p.31)`,
    'Contact your EDI coordinator before go-live. Test ISA15 = T. Envelope per section 2 (not repeated here).',
    ...rest.reverse().map((l) => l.replace(/\(required\)/g, '(M)').replace(/\(optional[^)]*\)/g, '(O)')),
    'Note: fields not listed are not used and should be ignored if recieved.',
  ].join('\n');
}

const TRUTH: Record<string, MapArtifact> = {
  '214': MAP_214_STATUSEVENT,
  '990': MAP_990_TENDERRESPONSE,
  '204': MAP_204_TENDER,
  '210': MAP_210_INVOICE,
  '211': MAP_211_BOL,
};
/** A value in each reference fixture swapped out, so no case is the fixture itself. */
const RENAME: Record<string, [string, string]> = {
  '214': ['0510938', '7777001'],
  '990': ['SHIP78001', 'LOAD55501'],
  '204': ['SHIPABC123', 'LOAD900100'],
  '210': ['INV55001', 'INV88120'],
  '211': ['BOL77001', 'BOL43009'],
};

export const EVAL_CASES: EvalCase[] = Object.keys(GUIDES).flatMap((set) => {
  const [from, to] = RENAME[set]!;
  const sample = REFERENCE_FIXTURES[set]!.split(from).join(to);
  return [
    { name: `${set} tidy guide`, transactionSet: set, truthMap: TRUTH[set]!, guideText: GUIDES[set]!, sample },
    { name: `${set} messy guide`, transactionSet: set, truthMap: TRUTH[set]!, guideText: messy(GUIDES[set]!), sample },
  ];
});
