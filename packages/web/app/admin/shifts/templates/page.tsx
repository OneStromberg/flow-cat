import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireManagerOrAdmin } from '../../../../lib/session';
import { getRequestGateway } from '../../../../lib/sheets';
import { listTemplates, sortTemplatesForDisplay, parseTemplateSort } from '@scourage/worklog-core';
import { TemplateTable } from './template-table';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function ShiftTemplatesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const admin = await requireManagerOrAdmin();
  if (!admin) redirect('/');
  const allTemplates = await listTemplates(getRequestGateway());
  const sp = await searchParams;
  const sort = parseTemplateSort(sp.sort, sp.dir, 'site');
  const templates = sortTemplatesForDisplay(allTemplates.filter((t) => t.active), sort);

  return (
    <main className="mx-auto max-w-2xl p-5">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Shift templates</h1>
        <Link
          href="/admin/shifts/new"
          className="rounded-lg bg-gray-900 px-3 py-1.5 text-sm font-medium text-white"
        >
          + New shift
        </Link>
      </div>

      {templates.length === 0 ? (
        <p className="mt-6 text-sm text-gray-500">No templates yet.</p>
      ) : (
        <div className="mt-6">
          <TemplateTable templates={templates} sort={sort} showSite />
        </div>
      )}
    </main>
  );
}
