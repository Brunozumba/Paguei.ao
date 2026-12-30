import 'dotenv/config';
import { getDb, closeDbPool } from './client.ts';
import { paymentMethods, paymentProviders, systemSettings } from './schema.ts';

async function runDevSeed() {
  if (process.env.NODE_ENV === 'production') {
    console.error('[db:seed] Bloqueado em produção. Seed destina-se apenas a desenvolvimento.');
    process.exit(1);
  }

  const db = getDb();
  if (!db) {
    console.error('[db:seed] DATABASE_URL não configurado. Configure o Neon antes de correr o seed.');
    process.exit(1);
  }

  await db
    .insert(systemSettings)
    .values({
      id: 'global',
      feePercent: '4.00',
      minPayoutAoa: 5000,
      autoApproveMerchants: false,
      maintenanceMode: false,
      config: { currency: 'AOA', country: 'AO' },
    })
    .onConflictDoNothing();

  await db
    .insert(paymentMethods)
    .values([
      { id: 'pm_mcx', code: 'mcx_express', name: 'Multicaixa Express', country: 'AO', currency: 'AOA', active: true },
      { id: 'pm_ref', code: 'bank_reference', name: 'Referência Bancária ATM', country: 'AO', currency: 'AOA', active: true },
      { id: 'pm_lnk', code: 'payment_link', name: 'Link de Pagamento', country: 'AO', currency: 'AOA', active: true },
    ])
    .onConflictDoNothing();

  await db
    .insert(paymentProviders)
    .values([
      { id: 'prov_momenu', code: 'momenu', displayName: 'Fornecedor Principal AO', supportsSplit: true, supportsRefunds: false, active: true },
      { id: 'prov_sandbox', code: 'sandbox_internal', displayName: 'PAGUEI! Sandbox', supportsSplit: true, supportsRefunds: true, active: true },
    ])
    .onConflictDoNothing();

  console.log('[db:seed] Catálogo base de desenvolvimento populado (sem segredos nem dados financeiros fictícios).');
  await closeDbPool();
}

void runDevSeed().catch((err) => {
  console.error('[db:seed] Erro:', err instanceof Error ? err.message : err);
  process.exit(1);
});
