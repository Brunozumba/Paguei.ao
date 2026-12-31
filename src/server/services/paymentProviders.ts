import { ApiGradePaymentProviderAdapter } from './apiGradePaymentClient.ts';
import { generateId } from '../lib/crypto.ts';

// ============================================================================
// Standardized Payment Provider Adapter Interface (Section 12)
// MoMenu is isolated strictly as a backend adapter. Never exposed to frontend.
// ============================================================================

export interface ProviderCreatePaymentInput {
  reference: string;
  merchantId: string;
  amountAoa: number;
  methodCode: 'mcx_express' | 'bank_reference';
  productName: string;
  customerPhone: string;
  customerName?: string;
  customerNif?: string;
  idempotencyKey: string;
  merchantSettlement?: {
    iban?: string;
    beneficiaryName?: string;
    beneficiaryNif?: string;
    merchantDirectAmountAoa?: number;
    platformFeeAmountAoa?: number;
  };
}

export interface ProviderCreatePaymentResult {
  ok: boolean;
  providerCode: string;
  providerTransactionId?: string;
  status: 'pending' | 'succeeded' | 'failed';
  entityCode?: string;
  atmReferenceNumber?: string;
  invoiceUrl?: string;
  splitConfirmedByProvider: boolean;
  splitStatus?: 'pending' | 'processing' | 'completed' | 'partial' | 'failed';
  failureCode?: string;
  failureMessage?: string;
  providerMetadata?: Record<string, unknown>;
}

export interface ProviderStatusResult {
  ok: boolean;
  status: 'pending' | 'succeeded' | 'failed' | 'cancelled';
  invoiceUrl?: string;
  failureReason?: string;
}

export interface ProviderRefundResult {
  ok: boolean;
  supported: boolean;
  providerRefundId?: string;
  status: 'pending' | 'succeeded' | 'failed';
  message: string;
}

export interface PaymentProviderAdapter {
  readonly code: string;
  readonly supportsSplit: boolean;
  readonly supportsRefunds: boolean;
  createPayment(input: ProviderCreatePaymentInput): Promise<ProviderCreatePaymentResult>;
  getPayment(providerTransactionId: string): Promise<ProviderStatusResult>;
  cancelPayment(providerTransactionId: string): Promise<{ ok: boolean; message: string }>;
  refundPayment(providerTransactionId: string, amountAoa: number, reason?: string): Promise<ProviderRefundResult>;
}

/**
 * Sandbox Internal Adapter (for `test` environment keys: sk_test_...)
 * Deterministic, fast, never touches live funds or external banking gateways.
 */
export class SandboxProviderAdapter implements PaymentProviderAdapter {
  readonly code = 'sandbox_internal';
  readonly supportsSplit = true;
  readonly supportsRefunds = true;

  async createPayment(input: ProviderCreatePaymentInput): Promise<ProviderCreatePaymentResult> {
    const providerTxId = generateId('sbx_tx');
    const isRef = input.methodCode === 'bank_reference';
    // Deterministic sandbox test phone rule: ending with 0000 simulates bank failure
    if (input.customerPhone.replace(/\D/g, '').endsWith('0000')) {
      return {
        ok: false,
        providerCode: this.code,
        providerTransactionId: providerTxId,
        status: 'failed',
        splitConfirmedByProvider: false,
        failureCode: 'SANDBOX_DECLINED',
        failureMessage: 'Pagamento recusado em Sandbox (número terminado em 0000 simula recusa).',
      };
    }

    return {
      ok: true,
      providerCode: this.code,
      providerTransactionId: providerTxId,
      status: isRef ? 'pending' : 'succeeded',
      entityCode: isRef ? '10142' : undefined,
      atmReferenceNumber: isRef ? String(Math.floor(100000000 + Math.random() * 899999999)) : undefined,
      splitConfirmedByProvider: Boolean(input.merchantSettlement?.iban),
    };
  }

  async getPayment(): Promise<ProviderStatusResult> {
    return { ok: true, status: 'succeeded' };
  }

  async cancelPayment(): Promise<{ ok: boolean; message: string }> {
    return { ok: true, message: 'Pagamento cancelado em ambiente Sandbox.' };
  }

  async refundPayment(_txId: string, amountAoa: number): Promise<ProviderRefundResult> {
    return {
      ok: true,
      supported: true,
      providerRefundId: generateId('sbx_ref'),
      status: 'succeeded',
      message: `Reembolso Sandbox de ${amountAoa} AOA concluído.`,
    };
  }
}

/** All production and Sandbox processor traffic is routed through ApiGrade. */
export function getPaymentAdapterForEnvironment(environment: 'test' | 'live'): PaymentProviderAdapter {
  return new ApiGradePaymentProviderAdapter(environment);
}
