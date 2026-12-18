// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import { SampleReview, factsOf, type ReviewSample } from './SampleReview';

afterEach(cleanup);

const STATUS = {
  kind: 'StatusEvent',
  canonicalVersion: '1',
  shipmentId: '7777001',
  statusCode: 'X1',
  occurredAt: '2026-07-01T09:15:00',
  location: { city: 'CHICAGO', state: 'IL' },
  references: [{ qualifier: 'BM', value: 'BOL12345' }],
};
const sample = (over: Partial<ReviewSample> = {}): ReviewSample => ({
  index: 1,
  hash: 'hash-1',
  confirmedBy: null,
  reading: [STATUS],
  ...over,
});

describe('factsOf', () => {
  it('turns a record into plain "where → value" facts and hides its shape fields', () => {
    expect(factsOf(STATUS)).toEqual([
      { path: 'Shipment id', value: '7777001' },
      { path: 'Status code', value: 'X1' },
      { path: 'Occurred at', value: '2026-07-01T09:15:00' },
      { path: 'Location › City', value: 'CHICAGO' },
      { path: 'Location › State', value: 'IL' },
      { path: 'References 1 › Qualifier', value: 'BM' },
      { path: 'References 1 › Value', value: 'BOL12345' },
    ]);
  });
});

describe('SampleReview', () => {
  it('shows each file as plain facts — no raw EDI or JSON', () => {
    render(<SampleReview samples={[sample()]} onConfirm={() => {}} onCertify={() => {}} />);
    const file = screen.getByRole('article', { name: 'File 1' });
    expect(within(file).getByText('Shipment status')).toBeTruthy();
    expect(within(file).getByText('Location › City')).toBeTruthy();
    expect(within(file).getByText('CHICAGO')).toBeTruthy();
    expect(file.textContent).not.toContain('{');
    expect(file.textContent).not.toContain('canonicalVersion');
    expect(within(file).getByText('Needs your check')).toBeTruthy();
  });

  it('keeps Certify disabled until every file is confirmed, and says how many remain', () => {
    const onCertify = vi.fn();
    render(
      <SampleReview
        samples={[sample(), sample({ index: 2, hash: 'hash-2', confirmedBy: 'operator' })]}
        onConfirm={() => {}}
        onCertify={onCertify}
      />,
    );
    const certify = screen.getByRole('button', { name: 'Certify' }) as HTMLButtonElement;
    expect(certify.disabled).toBe(true);
    expect(screen.getByText('1 file still to confirm.')).toBeTruthy();
    fireEvent.click(certify);
    expect(onCertify).not.toHaveBeenCalled();
  });

  it('confirming a file hands that exact file back', () => {
    const onConfirm = vi.fn();
    const s = sample();
    render(<SampleReview samples={[s]} onConfirm={onConfirm} onCertify={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'This is right' }));
    expect(onConfirm).toHaveBeenCalledWith(s);
  });

  it('enables Certify once everything is confirmed', () => {
    const onCertify = vi.fn();
    render(<SampleReview samples={[sample({ confirmedBy: 'operator' })]} onConfirm={() => {}} onCertify={onCertify} />);
    expect(screen.queryByRole('button', { name: 'This is right' })).toBeNull();
    expect(screen.getByText('Confirmed')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Certify' }));
    expect(onCertify).toHaveBeenCalledTimes(1);
  });

  it('an unreadable file says why, cannot be confirmed, and blocks Certify', () => {
    render(
      <SampleReview
        samples={[sample({ reading: null, error: 'SE segment count does not match' })]}
        onConfirm={() => {}}
        onCertify={() => {}}
      />,
    );
    expect(screen.getByText(/could not read this file: SE segment count does not match/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'This is right' })).toBeNull();
    expect((screen.getByRole('button', { name: 'Certify' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('1 file could not be read.')).toBeTruthy();
  });
});
