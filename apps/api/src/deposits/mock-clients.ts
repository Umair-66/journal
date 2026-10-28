import { randomUUID } from 'node:crypto';
import type { CrossrefClient, CrossrefState, PreservationClient, PreservationPackage, PreservationReceipt } from './clients';

// In-memory stand-ins for Crossref and the preservation service. Every test
// app uses these; nothing in the test suite can reach a real service.

export class MockCrossrefClient implements CrossrefClient {
  readonly submitted: { batchId: string; xml: string }[] = [];
  // What the submission log says next, per batch (default: success).
  next: CrossrefState = 'success';
  failSubmit = false;

  submit(xml: string, batchId: string): Promise<void> {
    if (this.failSubmit) return Promise.reject(new Error('Crossref refused the deposit (503): unavailable'));
    this.submitted.push({ batchId, xml });
    return Promise.resolve();
  }

  status(batchId: string): Promise<{ state: CrossrefState; message: string }> {
    if (!this.submitted.some((s) => s.batchId === batchId)) return Promise.resolve({ state: 'pending', message: 'Not yet in the submission log' });
    const message = this.next === 'success' ? 'Successfully added' : this.next === 'failure' ? 'Record not processed because of an invalid ISSN' : 'Crossref: queued';
    return Promise.resolve({ state: this.next, message });
  }

  reset(): void {
    this.submitted.length = 0;
    this.next = 'success';
    this.failSubmit = false;
  }
}

export class MockPreservationClient implements PreservationClient {
  readonly deposited: PreservationPackage[] = [];
  fail = false;

  deposit(pkg: PreservationPackage): Promise<PreservationReceipt> {
    if (this.fail) return Promise.reject(new Error('Preservation service unavailable'));
    this.deposited.push(pkg);
    return Promise.resolve({ receiptId: `mock-${randomUUID()}`, receivedAt: new Date() });
  }

  reset(): void {
    this.deposited.length = 0;
    this.fail = false;
  }
}
