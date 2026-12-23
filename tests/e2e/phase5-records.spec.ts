import { expect, test } from '@playwright/test';

async function routeCommonAuth(
  route: import('@playwright/test').Route,
  url: URL,
  permissions: string[],
  name: string,
  email: string,
): Promise<boolean> {
  if (url.pathname === '/api/auth/login') {
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ token: 'test-token' }),
    });
    return true;
  }
  if (url.pathname === '/api/auth/me') {
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        user: { name, email, role: 'staff', permissions },
      }),
    });
    return true;
  }
  return false;
}

async function signIn(page: import('@playwright/test').Page, email: string) {
  await page.goto('/portal/');
  await page.locator('#loginEmail').fill(email);
  await page.locator('#loginPassword').fill('local-password-1234');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('#staff-workspace')).toBeVisible();
  // Sidebar groups other than the current one start closed; open them all.
  await page.evaluate(() =>
    document
      .querySelectorAll<HTMLButtonElement>('.nav-group-toggle[aria-expanded="false"]')
      .forEach((toggle) => toggle.click()),
  );
}

test.describe('quotations workspace', () => {
  test('hides the quotations nav entry without quotation.read permission', async ({ page }) => {
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (
        await routeCommonAuth(route, url, ['dashboard.read'], 'Dashboard Only', 'dash@jackys.com')
      )
        return;
      await route.continue();
    });

    await signIn(page, 'dash@jackys.com');
    await expect(page.locator('#quotationsNav')).toBeHidden();
  });

  test('lists quotations, creates one, and opens the print view', async ({ page }) => {
    const quotation = {
      id: '801',
      quotationReference: 'QTN-2026-00001',
      customerName: 'Quotation Customer',
      contactNumber: '0500000000',
      projectName: 'AC servicing',
      siteLocation: 'Dubai Marina',
      products: [],
      parts: [],
      grandTotal: 0,
      updatedAt: '2026-09-26T08:00:00.000Z',
    };
    let createBody: unknown = null;

    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (
        await routeCommonAuth(
          route,
          url,
          ['quotation.read', 'quotation.write'],
          'Sales Operator',
          'sales@jackys.com',
        )
      )
        return;
      if (url.pathname === '/api/quotations/months') {
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({ months: [] }),
        });
        return;
      }
      if (url.pathname === '/api/quotations' && request.method() === 'GET') {
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({ quotations: [quotation] }),
        });
        return;
      }
      if (url.pathname === '/api/quotation-links/pick-jobs') {
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            jobs: [
              {
                id: '55',
                jobCardReference: 'JBC-2026-00055',
                customerName: 'Quotation Customer',
                customerType: 'B2C',
                customerContact: '0500000000',
                modelNo: 'WM100',
                brand: 'LG',
                itemDescription: 'Washing machine',
                jobFinalStatus: 'Customer approval pending',
                warrantyStatus: 'Out Warranty',
                openDays: 2,
                quotationReference: null,
              },
            ],
          }),
        });
        return;
      }
      if (url.pathname === '/api/quotation-links/create' && request.method() === 'POST') {
        createBody = request.postDataJSON();
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({ quotation }),
        });
        return;
      }
      if (url.pathname === '/api/quotations/801' && request.method() === 'GET') {
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({ quotation }),
        });
        return;
      }
      await route.continue();
    });

    await signIn(page, 'sales@jackys.com');
    await page.locator('#quotationsNav').dispatchEvent('click');
    await expect(page.getByRole('heading', { name: 'Quotations' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'QTN-2026-00001' })).toBeVisible();

    // New quotation starts with the job card pick list (modification #420).
    await page.getByRole('tab', { name: 'New quotation' }).click();
    const picker = page.getByRole('dialog');
    await expect(picker).toContainText('Select the job cards to quote');
    await picker.getByLabel('Tick JBC-2026-00055').check();
    await picker.getByRole('button', { name: /Continue to quotation/ }).click();
    await expect(page.locator('#quotationCreatePanel')).toBeVisible();
    await expect(page.locator('#quotationPickedJobs')).toContainText('JBC-2026-00055');
    await expect(page.locator('#qtcCustomerName')).toHaveValue('Quotation Customer');
    await expect(page.locator('#qtcCustomerName')).toHaveAttribute('readonly', '');
    await page.locator('#qtcErpStatus').selectOption('Pending invoice');
    await page
      .locator('#quotationCreatePanel')
      .getByRole('button', { name: 'Save quotation' })
      .click();
    // Saving asks for the quotation status first; keep the default (Pending).
    await page.locator('#qStatusOk').click();

    await expect(page.locator('#workspaceMessage')).toHaveText(
      'Quotation QTN-2026-00001 created. It is linked to the job card.',
    );
    await expect(page.locator('#quotationDetailHeading')).toHaveText('QTN-2026-00001');
    expect((createBody as { quotation?: { customerName?: string } }).quotation?.customerName).toBe(
      'Quotation Customer',
    );
    expect((createBody as { jobCardIds?: string[] }).jobCardIds).toEqual(['55']);

    await page.context().addInitScript(() => {
      window.print = () => {};
    });
    const popupPromise = page.waitForEvent('popup');
    await page.getByRole('button', { name: 'Print' }).click();
    const popup = await popupPromise;
    await popup.waitForLoadState('load').catch(() => {});
    await expect.poll(() => popup.content()).toContain('QTN-2026-00001');
  });
});

test.describe('inspections workspace', () => {
  test('hides the inspections nav entry without inspection.read permission', async ({ page }) => {
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (
        await routeCommonAuth(route, url, ['dashboard.read'], 'Dashboard Only', 'dash2@jackys.com')
      )
        return;
      await route.continue();
    });

    await signIn(page, 'dash2@jackys.com');
    await expect(page.locator('#inspectionsNav')).toBeHidden();
  });

  test('lists inspections, creates one, and opens the print view', async ({ page }) => {
    const inspection = {
      id: '901',
      inspectionReference: 'INS-2026-00001',
      customerName: 'Inspection Customer',
      contactNumber: '0500000000',
      projectName: 'Chiller inspection',
      siteLocation: 'JLT',
      products: [],
      faultyParts: [],
      updatedAt: '2026-09-26T08:00:00.000Z',
    };
    let createBody: unknown = null;

    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (
        await routeCommonAuth(
          route,
          url,
          ['inspection.read', 'inspection.write'],
          'Inspector',
          'inspector@jackys.com',
        )
      )
        return;
      if (url.pathname === '/api/inspections' && request.method() === 'GET') {
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({ inspections: [inspection] }),
        });
        return;
      }
      if (url.pathname === '/api/inspections' && request.method() === 'POST') {
        createBody = request.postDataJSON();
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({ inspection }),
        });
        return;
      }
      if (url.pathname === '/api/inspections/901' && request.method() === 'GET') {
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({ inspection }),
        });
        return;
      }
      await route.continue();
    });

    await signIn(page, 'inspector@jackys.com');
    await page.locator('#inspectionsNav').dispatchEvent('click');
    await expect(page.getByRole('heading', { name: 'Inspections' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'INS-2026-00001' })).toBeVisible();

    await page.getByRole('tab', { name: 'New inspection' }).click();
    await expect(page.locator('#inspectionCreatePanel')).toBeVisible();
    await page.locator('#iqcCustomerName').fill('Inspection Customer');
    await page.locator('#iqcCustomerType').selectOption('B2C');
    await page
      .locator('#inspectionCreatePanel')
      .getByRole('button', { name: 'Save inspection' })
      .click();

    await expect(page.locator('#workspaceMessage')).toHaveText(
      'Inspection INS-2026-00001 created.',
    );
    await expect(page.locator('#inspectionDetailHeading')).toHaveText('INS-2026-00001');
    expect((createBody as { customerName?: string }).customerName).toBe('Inspection Customer');

    await page.context().addInitScript(() => {
      window.print = () => {};
    });
    const popupPromise = page.waitForEvent('popup');
    await page.getByRole('button', { name: 'Print' }).click();
    const popup = await popupPromise;
    await popup.waitForLoadState('load').catch(() => {});
    await expect.poll(() => popup.content()).toContain('INS-2026-00001');
  });
});

test.describe('warranty approvals workspace', () => {
  test('hides the warranty approvals nav entry without warranty_approval.read permission', async ({
    page,
  }) => {
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (
        await routeCommonAuth(route, url, ['dashboard.read'], 'Dashboard Only', 'dash3@jackys.com')
      )
        return;
      await route.continue();
    });

    await signIn(page, 'dash3@jackys.com');
    await expect(page.locator('#warrantyApprovalsNav')).toBeHidden();
  });

  test('picking a WIP job card or a quotation fills the approval request form', async ({
    page,
  }) => {
    let posted: Record<string, unknown> | null = null;
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (
        await routeCommonAuth(
          route,
          url,
          ['warranty_approval.read', 'warranty_approval.write'],
          'Warranty Operator',
          'warranty@jackys.com',
        )
      )
        return;
      const json = (body: unknown) =>
        route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
      if (url.pathname === '/api/job-cards') {
        expect(url.searchParams.get('forApproval')).toBe('true');
        await json({
          jobCards: [
            {
              id: '701',
              jobCardReference: 'JBC-2026-00701',
              customerName: 'Acme Trading',
              customerContact: '0501112222',
              itemDescription: 'Split AC 2T',
              warrantyStatus: 'Out Warranty',
              jobFinalStatus: 'Customer approval pending',
              grandTotal: '350.00',
            },
          ],
        });
        return;
      }
      if (url.pathname === '/api/quotations') {
        await json({
          quotations: [
            {
              id: '801',
              quotationReference: 'QO-2026-00801',
              customerName: 'Beta School',
              contactNumber: '0509998888',
              projectName: 'Beta Campus',
              warrantyStatus: 'Out Warranty',
              grandTotal: '1200.00',
            },
          ],
        });
        return;
      }
      if (url.pathname === '/api/warranty-approvals' && request.method() === 'GET') {
        await json({ approvals: [] });
        return;
      }
      if (url.pathname === '/api/warranty-approvals' && request.method() === 'POST') {
        posted = request.postDataJSON();
        await route.abort();
        return;
      }
      await route.continue();
    });

    await signIn(page, 'warranty@jackys.com');
    await page.locator('#warrantyApprovalsNav').dispatchEvent('click');
    await page.getByRole('tab', { name: 'New approval request' }).click();

    await page.locator('#waJobCardRef').fill('JBC-2026-00701');
    await expect(page.locator('#waCustomerName')).toHaveValue('Acme Trading');
    await expect(page.locator('#waWarrantyStatus')).toHaveValue('Out Warranty');
    await expect(page.locator('#waEstimatedCost')).toHaveValue('350');
    await expect(page.locator('#waCustomerName')).toHaveClass(/master-filled/);

    await page.locator('#waQuotationRef').fill('QO-2026-00801');
    await expect(page.locator('#waJobCardRef')).toHaveValue('');
    await expect(page.locator('#waCustomerName')).toHaveValue('Beta School');
    await expect(page.locator('#waItemDescription')).toHaveValue('Beta Campus');
    await expect(page.locator('#waWarrantyStatus')).toHaveValue('Out Warranty');
    await expect(page.locator('#waEstimatedCost')).toHaveValue('1200');

    await page
      .locator('#warrantyApprovalCreatePanel')
      .getByRole('button', { name: 'Create approval request' })
      .click();
    await expect.poll(() => posted).not.toBeNull();
    expect(posted).toMatchObject({ quotationId: '801', customerName: 'Beta School' });
    expect(posted).not.toHaveProperty('jobCardId');
  });

  test('rejects a request with neither a job card nor a quotation without a network call', async ({
    page,
  }) => {
    let requestCount = 0;
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (
        await routeCommonAuth(
          route,
          url,
          ['warranty_approval.read', 'warranty_approval.write'],
          'Warranty Operator',
          'warranty@jackys.com',
        )
      )
        return;
      if (url.pathname === '/api/warranty-approvals' && request.method() === 'GET') {
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({ approvals: [] }),
        });
        return;
      }
      if (url.pathname === '/api/warranty-approvals' && request.method() === 'POST') {
        requestCount += 1;
        await route.continue();
        return;
      }
      await route.continue();
    });

    await signIn(page, 'warranty@jackys.com');
    await page.locator('#warrantyApprovalsNav').dispatchEvent('click');
    await expect(page.getByRole('heading', { name: 'Warranty approvals' })).toBeVisible();

    await page.getByRole('tab', { name: 'New approval request' }).click();
    await page
      .locator('#warrantyApprovalCreatePanel')
      .getByRole('button', { name: 'Create approval request' })
      .click();

    await expect(page.locator('#workspaceMessage')).toHaveText(
      'Pick exactly one of a job card or a quotation.',
    );
    expect(requestCount).toBe(0);
  });

  test('creates a warranty approval request and shows the customer approval link', async ({
    page,
  }) => {
    const approval = {
      id: '1001',
      approvalReference: 'WA-2026-00001',
      jobCardId: '701',
      jobCardReference: 'JBC-2026-00001',
      customerName: 'Warranty Customer',
      contactNumber: '0500000000',
      itemDescription: 'Split AC unit',
      warrantyStatus: 'Out of Warranty',
      estimatedCost: 350,
      notes: null,
      status: 'Pending',
      accessToken: 'test-access-token',
      decidedAt: null,
      decidedByName: null,
      decisionNotes: null,
      createdAt: '2026-09-26T08:00:00.000Z',
      updatedAt: '2026-09-26T08:00:00.000Z',
    };
    let createBody: unknown = null;

    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (
        await routeCommonAuth(
          route,
          url,
          ['warranty_approval.read', 'warranty_approval.write'],
          'Warranty Operator',
          'warranty2@jackys.com',
        )
      )
        return;
      if (url.pathname === '/api/warranty-approvals' && request.method() === 'GET') {
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({ approvals: [approval] }),
        });
        return;
      }
      if (url.pathname === '/api/warranty-approvals' && request.method() === 'POST') {
        createBody = request.postDataJSON();
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({ approval }),
        });
        return;
      }
      if (url.pathname === '/api/warranty-approvals/1001' && request.method() === 'GET') {
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({ approval }),
        });
        return;
      }
      await route.continue();
    });

    await signIn(page, 'warranty2@jackys.com');
    await page.locator('#warrantyApprovalsNav').dispatchEvent('click');
    await page.getByRole('tab', { name: 'New approval request' }).click();
    await page.locator('#waJobCardId').evaluate((el) => ((el as HTMLInputElement).value = '701'));
    await page.locator('#waCustomerName').fill('Warranty Customer');
    await page.locator('#waItemDescription').fill('Split AC unit');
    await page
      .locator('#warrantyApprovalCreatePanel')
      .getByRole('button', { name: 'Create approval request' })
      .click();

    await expect(page.locator('#workspaceMessage')).toHaveText(
      'Warranty approval request WA-2026-00001 created.',
    );
    expect((createBody as { jobCardId?: string }).jobCardId).toBe('701');
    await expect(page.locator('#warrantyApprovalLinkInput')).toHaveValue(
      /\/portal\/approve\.html\?token=test-access-token$/,
    );
  });
});

test.describe('operational dashboard', () => {
  test('renders summary tiles from the dashboard endpoint', async ({ page }) => {
    const summary = {
      complaints: { total: 12, byStatus: { New: 4, 'Under Review': 8 } },
      appointments: { total: 6, today: 2, byStatus: { Scheduled: 6 } },
      jobCards: { total: 3, byStatus: { Open: 2, Completed: 1 } },
      quotations: { total: 5, thisMonth: 2 },
      inspections: { total: 4, thisMonth: 1 },
      warrantyApprovals: { total: 2, byStatus: { Pending: 1, Approved: 1 } },
    };

    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (
        await routeCommonAuth(
          route,
          url,
          ['dashboard.read'],
          'Dashboard Viewer',
          'dashboard@jackys.com',
        )
      )
        return;
      if (url.pathname === '/api/dashboard/summary' && request.method() === 'GET') {
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({ summary }),
        });
        return;
      }
      await route.continue();
    });

    await signIn(page, 'dashboard@jackys.com');
    await page.getByRole('button', { name: 'Dashboard', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();

    await expect(page.locator('#dashComplaintTiles')).toContainText('12');
    await expect(page.locator('#dashComplaintTiles')).toContainText('New');
    await expect(page.locator('#dashAppointmentTiles')).toContainText('Today');
    await expect(page.locator('#dashJobCardTiles')).toContainText('Open');
    await expect(page.locator('#dashQuotationInspectionTiles')).toContainText('Quotations (total)');
    await expect(page.locator('#dashWarrantyApprovalTiles')).toContainText('Pending');
  });

  // modification.md #6: dashboard tiles are clickable and drill down into
  // the filtered underlying list.
  test('clicking a status tile jumps to the filtered list (modification.md #6)', async ({
    page,
  }) => {
    const summary = {
      complaints: { total: 12, byStatus: { New: 4, 'Under Review': 8 } },
      appointments: { total: 6, today: 2, byStatus: { Scheduled: 6 } },
      jobCards: { total: 3, byStatus: { Open: 2, Completed: 1 } },
      quotations: { total: 5, thisMonth: 2 },
      inspections: { total: 4, thisMonth: 1 },
      warrantyApprovals: { total: 2, byStatus: { Pending: 1, Approved: 1 } },
    };
    const complaintListUrls: string[] = [];

    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (
        await routeCommonAuth(
          route,
          url,
          ['dashboard.read', 'complaints.read'],
          'Dashboard Viewer',
          'dashboard@jackys.com',
        )
      )
        return;
      if (url.pathname === '/api/dashboard/summary' && request.method() === 'GET') {
        await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ summary }) });
        return;
      }
      if (url.pathname === '/api/complaints' && request.method() === 'GET') {
        complaintListUrls.push(request.url());
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({ complaints: [] }),
        });
        return;
      }
      await route.continue();
    });

    await signIn(page, 'dashboard@jackys.com');
    await page.getByRole('button', { name: 'Dashboard', exact: true }).click();

    await page.locator('#dashComplaintTiles').getByText('New', { exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Complaint inbox' })).toBeVisible();
    await expect(page.locator('#complaintStatusFilter')).toHaveValue('New');
    expect(complaintListUrls.at(-1)).toContain('status=New');
  });

  // The page-open load (all statuses) can answer after the tile's filtered load.
  // The slow unfiltered reply must not overwrite the Awaiting job card list.
  test('Awaiting job card tile keeps its filter when the unfiltered list answers late', async ({
    page,
  }) => {
    const summary = {
      complaints: { total: 0, byStatus: {} },
      appointments: { total: 0, today: 0, byStatus: {} },
      jobCards: { total: 1, byStatus: { Delivered: 1 }, awaitingCreation: 1 },
      quotations: { total: 0, thisMonth: 0 },
      inspections: { total: 0, thisMonth: 0 },
      warrantyApprovals: { total: 0, byStatus: {} },
    };
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (
        await routeCommonAuth(
          route,
          url,
          ['dashboard.read', 'service_job_card.read'],
          'Dashboard Viewer',
          'dashboard@jackys.com',
        )
      )
        return;
      if (url.pathname === '/api/dashboard/summary') {
        await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ summary }) });
        return;
      }
      if (url.pathname === '/api/job-cards/awaiting') {
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            appointments: [
              {
                id: 'a1',
                appointmentReference: 'APT-2026-00099',
                customerName: 'Awaiting Customer',
                appointmentDate: '2026-10-12',
                status: 'Completed',
              },
            ],
          }),
        });
        return;
      }
      if (url.pathname === '/api/job-cards' && request.method() === 'GET') {
        await new Promise((resolve) => setTimeout(resolve, 800));
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            jobCards: [
              {
                id: 'j1',
                jobCardReference: 'JBC-2026-00001',
                appointmentReference: 'APT-2026-00001',
                customerName: 'Delivered Customer',
                appointmentDate: '2026-10-01',
                status: 'Delivered',
                jobFinalStatus: 'Repair Completed',
                finalStatus: 'Delivered',
              },
            ],
          }),
        });
        return;
      }
      await route.continue();
    });

    await signIn(page, 'dashboard@jackys.com');
    await page.getByRole('button', { name: 'Dashboard', exact: true }).click();
    await page.locator('#dashJobCardTiles').getByText('Awaiting job card').click();
    await expect(page.locator('#jobCardStatusFilter')).toHaveValue('awaiting-job-card');
    await expect(page.locator('#jobCardsBody')).toContainText('APT-2026-00099');
    await page.waitForTimeout(1500);
    await expect(page.locator('#jobCardsBody')).toContainText('APT-2026-00099');
    await expect(page.locator('#jobCardsBody')).not.toContainText('Delivered Customer');
  });

  test('Edit job highlights master fields and fills blank item fields from the stock master', async ({
    page,
  }) => {
    const card = {
      id: '801',
      jobCardReference: 'JBC-2026-00801',
      appointmentReference: 'APT-2026-00801',
      appointmentDate: '2026-10-05',
      customerName: 'Master Customer',
      contactNumber: '0500000000',
      faultDescription: 'Does not start.',
      status: 'Open',
      jobFinalStatus: 'WIP',
      brand: 'VENUS',
      modelNo: 'vg352cs',
      itemDescription: 'VENUS vg352cs',
      salesman: 'Master Salesman',
      parts: [],
      createdAt: '2026-10-05T08:00:00.000Z',
      updatedAt: '2026-10-05T08:00:00.000Z',
    };
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (
        await routeCommonAuth(
          route,
          url,
          ['service_job_card.read', 'service_job_card.write'],
          'Job Operator',
          'jobs@jackys.com',
        )
      )
        return;
      if (url.pathname === '/api/job-cards' && request.method() === 'GET') {
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            jobCards: [card],
            pagination: { page: 1, pageSize: 50, total: 1, totalPages: 1 },
          }),
        });
        return;
      }
      if (url.pathname === '/api/job-cards/801' && request.method() === 'GET') {
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            jobCard: card,
            history: [],
            masterFields: ['salesman', 'modelNo', 'brand', 'mainGroup', 'groupName', 'subGroup'],
            masterFill: {
              itemCode: 'VG352CSDX',
              mainGroup: 'MDA',
              groupName: 'COOKING',
              subGroup: 'GAS COOKER',
            },
          }),
        });
        return;
      }
      await route.continue();
    });
    await signIn(page, 'jobs@jackys.com');
    await page.getByRole('button', { name: 'JBC-2026-00801' }).click();
    await expect(page.locator('#jceMainGroup')).toHaveValue('MDA');
    await expect(page.locator('#jceGroupName')).toHaveValue('COOKING');
    await expect(page.locator('#jceSubGroup')).toHaveValue('GAS COOKER');
    await expect(page.locator('#jceMainGroup')).toHaveClass(/master-filled/);
    await expect(page.locator('#jceBrand')).toHaveClass(/master-filled/);
    await expect(page.locator('#jceSalesman')).toHaveClass(/master-filled/);
    await expect(page.locator('#jceSerialNo')).not.toHaveClass(/master-filled/);
  });
});

test.describe('customer approval workflow', () => {
  test('moving a job from Customer approval pending to WIP asks how the customer approved', async ({
    page,
  }) => {
    let card: Record<string, unknown> = {
      id: '811',
      jobCardReference: 'JBC-2026-00811',
      customerName: 'Approval Customer',
      contactNumber: '0500000811',
      status: 'Open',
      jobFinalStatus: 'Customer approval pending',
      quotationId: '95',
      quotationReference: 'QO-2026-00095',
      parts: [],
      createdAt: '2026-10-05T08:00:00.000Z',
      updatedAt: '2026-10-05T08:00:00.000Z',
    };
    let patched: Record<string, unknown> | null = null;
    let uploads = 0;
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (
        await routeCommonAuth(
          route,
          url,
          [
            'service_job_card.read',
            'service_job_card.write',
            'warranty_approval.read',
            'quotation.read',
          ],
          'Job Operator',
          'jobs@jackys.com',
        )
      )
        return;
      const json = (body: unknown) =>
        route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
      if (url.pathname === '/api/job-cards' && request.method() === 'GET') {
        await json({
          jobCards: [card],
          pagination: { page: 1, pageSize: 50, total: 1, totalPages: 1 },
        });
        return;
      }
      if (url.pathname === '/api/job-cards/811' && request.method() === 'GET') {
        await json({
          jobCard: card,
          history: [],
          approval: {
            id: '31',
            approvalReference: 'WA-2026-00031',
            status: 'Pending',
          },
        });
        return;
      }
      if (url.pathname === '/api/job-cards/811' && request.method() === 'PATCH') {
        patched = request.postDataJSON();
        card = { ...card, jobFinalStatus: 'WIP' };
        await json({ jobCard: card });
        return;
      }
      if (url.pathname === '/api/job-cards/811/attachments') {
        if (request.method() === 'POST') uploads += 1;
        await json(request.method() === 'POST' ? { attachment: { id: '1' } } : { attachments: [] });
        return;
      }
      await route.continue();
    });
    await signIn(page, 'jobs@jackys.com');
    await page.getByRole('button', { name: 'JBC-2026-00811' }).click();
    await expect(page.locator('#jobCardWorkflowLinks')).toContainText('WA-2026-00031');
    await expect(page.locator('#jobCardWorkflowLinks')).toContainText('QO-2026-00095');
    await expect(page.locator('#jceJobFinalStatus')).toHaveValue('Customer approval pending');

    await page.locator('#jceJobFinalStatus').selectOption('WIP');
    await page.locator('#jobCardContentForm').getByRole('button', { name: /Save/ }).click();
    const dialog = page.locator('dialog[open].tm-dlg');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: /Save and continue/ }).click();
    await expect(dialog.locator('#peError')).toHaveText('Enter a remark.');
    expect(patched).toBeNull();

    await dialog.locator('#peRemark').fill('Mail from the principal');
    await dialog.getByRole('button', { name: /Save and continue/ }).click();
    await expect(dialog.locator('#peError')).toHaveText('Choose how the customer approved.');
    expect(patched).toBeNull();

    await dialog.locator('#caMethod').selectOption('Email');
    await dialog.locator('#caFile').setInputFiles({
      name: 'approval.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('approved'),
    });
    await dialog.getByRole('button', { name: /Save and continue/ }).click();
    await expect.poll(() => patched).not.toBeNull();
    expect(patched).toMatchObject({
      jobFinalStatus: 'WIP',
      approvalMethod: 'Email',
      approvalNotes: 'Mail from the principal',
      pendingExit: { remark: 'Mail from the principal' },
    });
    expect(uploads).toBe(1);
  });

  test('moving a job out of Spare pending asks for the date the spare parts arrived and a remark', async ({
    page,
  }) => {
    let card: Record<string, unknown> = {
      id: '812',
      jobCardReference: 'JBC-2026-00812',
      customerName: 'Spare Customer',
      contactNumber: '0500000812',
      status: 'Open',
      jobFinalStatus: 'Spare pending',
      parts: [],
      createdAt: '2026-10-05T08:00:00.000Z',
      updatedAt: '2026-10-05T08:00:00.000Z',
    };
    let patched: Record<string, unknown> | null = null;
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (
        await routeCommonAuth(
          route,
          url,
          ['service_job_card.read', 'service_job_card.write'],
          'Job Operator',
          'jobs@jackys.com',
        )
      )
        return;
      const json = (body: unknown) =>
        route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
      if (url.pathname === '/api/job-cards' && request.method() === 'GET') {
        await json({
          jobCards: [card],
          pagination: { page: 1, pageSize: 50, total: 1, totalPages: 1 },
        });
        return;
      }
      if (url.pathname === '/api/job-cards/812' && request.method() === 'GET') {
        await json({ jobCard: card, history: [], approval: null, pendingSince: '2020-01-01' });
        return;
      }
      if (url.pathname === '/api/job-cards/812' && request.method() === 'PATCH') {
        patched = request.postDataJSON();
        card = { ...card, jobFinalStatus: 'WIP' };
        await json({ jobCard: card });
        return;
      }
      await route.continue();
    });
    await signIn(page, 'jobs@jackys.com');
    await page.getByRole('button', { name: 'JBC-2026-00812' }).click();
    await page.locator('#jceJobFinalStatus').selectOption('WIP');
    await page.locator('#jobCardContentForm').getByRole('button', { name: /Save/ }).click();
    const dialog = page.locator('dialog[open].tm-dlg');
    await expect(dialog).toContainText('Spare parts received');
    await expect(dialog.locator('#caMethod')).toHaveCount(0);
    await dialog.getByRole('button', { name: /Pause start/ }).click();
    await expect(dialog.locator('#peDate')).toHaveValue('2020-01-01');
    await dialog.getByRole('button', { name: /Save and continue/ }).click();
    await expect(dialog.locator('#peError')).toHaveText('Enter a remark.');
    await dialog.locator('#peRemark').fill('Burner set arrived');
    await dialog.getByRole('button', { name: /Save and continue/ }).click();
    await expect.poll(() => patched).not.toBeNull();
    expect(patched).toMatchObject({
      jobFinalStatus: 'WIP',
      pendingExit: { date: '2020-01-01', remark: 'Burner set arrived' },
    });
  });

  test('quotation list and detail show the customer approval status', async ({ page }) => {
    const quotation = {
      id: '95',
      quotationReference: 'QO-2026-00095',
      customerName: 'Gems School',
      contactNumber: '0500000095',
      projectName: 'Gems Campus',
      siteLocation: 'RAK',
      warrantyStatus: 'Out Warranty',
      products: [],
      parts: [],
      labourAmount: '0',
      grandTotal: '0',
      approvalId: '31',
      approvalReference: 'WA-2026-00031',
      approvalStatus: 'Approved',
      approvalMethod: 'Phone',
      updatedAt: '2026-10-05T08:00:00.000Z',
    };
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (
        await routeCommonAuth(
          route,
          url,
          ['quotation.read', 'quotation.write', 'warranty_approval.read'],
          'Quote Operator',
          'quotes@jackys.com',
        )
      )
        return;
      if (url.pathname === '/api/quotations' && request.method() === 'GET') {
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            quotations: [quotation],
            pagination: { page: 1, pageSize: 50, total: 1, totalPages: 1 },
          }),
        });
        return;
      }
      if (url.pathname === '/api/quotations/95' && request.method() === 'GET') {
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({ quotation }),
        });
        return;
      }
      await route.continue();
    });
    await signIn(page, 'quotes@jackys.com');
    await page.locator('#quotationsNav').dispatchEvent('click');
    await expect(page.locator('#quotationsBody')).toContainText('Approved');
    await page.getByRole('button', { name: 'QO-2026-00095' }).click();
    await expect(page.locator('#quotationApprovalStatus')).toContainText('Approved');
    await expect(page.locator('#quotationApprovalStatus')).toContainText('Phone');
    await expect(page.locator('#quotationApprovalStatus')).toContainText('WA-2026-00031');
  });
});

test.describe('quotation and inspection forms', () => {
  test('Add product shows a visible row and Project name suggests B2B master names', async ({
    page,
  }) => {
    await page.route('**/api/**', async (route) => {
      const url = new URL(route.request().url());
      if (
        await routeCommonAuth(
          route,
          url,
          ['quotation.read', 'quotation.write', 'inspection.read', 'inspection.write'],
          'Sales Operator',
          'sales@jackys.com',
        )
      )
        return;
      if (url.pathname === '/api/quotations' || url.pathname === '/api/inspections') {
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({ quotations: [], inspections: [] }),
        });
        return;
      }
      if (url.pathname === '/api/b2b-branches') {
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            branches: [
              { custCode: 'C1', branchName: 'GEMS Cambridge', salesman: null },
              { custCode: 'C2', branchName: 'GEMS Modern Academy', salesman: null },
            ],
          }),
        });
        return;
      }
      if (url.pathname === '/api/stock/items') {
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            items: [
              {
                itemCode: 'VG352CSDX',
                itemDesc: 'VENUS GAS COOKER 3 BURNER',
                brand: 'VENUS',
                mainGroup: 'MDA',
                groupName: 'COOKING',
                subGroup: 'GAS COOKER',
              },
            ],
          }),
        });
        return;
      }
      if (url.pathname === '/api/quotation-links/pick-jobs') {
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            jobs: [
              {
                id: '55',
                jobCardReference: 'JBC-2026-00055',
                customerName: 'Quotation Customer',
                customerType: 'B2C',
                customerContact: '0500000000',
                modelNo: '',
                itemDescription: '',
                jobFinalStatus: 'Customer approval pending',
                warrantyStatus: 'Out Warranty',
                openDays: 2,
                quotationReference: null,
              },
            ],
          }),
        });
        return;
      }
      await route.continue();
    });
    await signIn(page, 'sales@jackys.com');

    await page.locator('#quotationsNav').dispatchEvent('click');
    await page.getByRole('tab', { name: 'New quotation' }).click();
    const picker = page.getByRole('dialog');
    await picker.getByLabel('Tick JBC-2026-00055').check();
    await picker.getByRole('button', { name: /Continue to quotation/ }).click();
    await page.locator('#qtcProjectName').fill('GEMS');
    await expect(page.locator('#qtcProjectList option')).toHaveCount(2);
    // The ticked job card brings its own unit; Add unit adds a second one.
    await expect(page.locator('#qtcUnits .q-unit')).toHaveCount(1);
    await page.locator('#qtcAddUnitButton').click();
    await expect(page.locator('#qtcUnits .q-unit')).toHaveCount(2);
    const unit = page.locator('#qtcUnits .q-unit').first();
    await unit.locator('[data-ufield="partNo"]').fill('VG352');
    await expect(page.locator('#qUnitCodes option')).toHaveCount(1);
    await unit.locator('[data-ufield="partNo"]').fill('VG352CSDX');
    await expect(unit.locator('[data-ufield="description"]')).toHaveValue(
      'VENUS GAS COOKER 3 BURNER',
    );
    await expect(unit.locator('[data-ufield="partNo"]')).toHaveClass(/master-filled/);
    await page.locator('#qtcAddGeneralChargeButton').click();
    await expect(page.locator('#qtcGeneralCharges [data-charge]').first()).toBeVisible();

    await page.locator('#inspectionsNav').dispatchEvent('click');
    await page.getByRole('tab', { name: /New inspection/ }).click();
    await page.locator('#iqcProjectName').fill('GEMS');
    await expect(page.locator('#iqcProjectList option')).toHaveCount(2);
    await page.locator('#iqcAddProductButton').click();
    await expect(page.locator('#iqcProductsBody tr').first()).toBeVisible();
  });
});

test.describe('service job-card attachments', () => {
  const openJobCard = {
    id: '701',
    jobCardReference: 'JBC-2026-00001',
    appointmentReference: 'APT-2026-00001',
    appointmentDate: '2026-10-05',
    customerName: 'Job Card Customer',
    contactNumber: '0500000000',
    faultDescription: 'The appliance does not start.',
    status: 'Open',
    finalizedAt: null,
    finalizedBy: null,
    createdAt: '2026-09-26T08:00:00.000Z',
    updatedAt: '2026-09-26T08:00:00.000Z',
  };

  test('uploads, lists, downloads, and removes a job-card attachment', async ({ page }) => {
    let attachments: Array<{
      id: string;
      fileName: string;
      contentType: string;
      sizeBytes: number;
      downloadUrl: string;
    }> = [];
    let deletedId: string | null = null;

    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (
        await routeCommonAuth(
          route,
          url,
          ['service_job_card.read', 'service_job_card.write'],
          'Job Card Operator',
          'jobcards2@jackys.com',
        )
      )
        return;
      if (url.pathname === '/api/job-cards' && request.method() === 'GET') {
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            jobCards: [openJobCard],
            pagination: { page: 1, pageSize: 50, total: 1, totalPages: 1 },
          }),
        });
        return;
      }
      if (url.pathname === '/api/job-cards/701' && request.method() === 'GET') {
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({ jobCard: openJobCard, history: [] }),
        });
        return;
      }
      if (url.pathname === '/api/job-cards/701/attachments' && request.method() === 'GET') {
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({ attachments }),
        });
        return;
      }
      if (url.pathname === '/api/job-cards/701/attachments' && request.method() === 'POST') {
        attachments = [
          {
            id: 'att-1',
            fileName: 'inspection-photo.pdf',
            contentType: 'application/pdf',
            sizeBytes: 20480,
            downloadUrl: '/api/attachments/att-1/download?sig=abc',
          },
        ];
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({ attachment: attachments[0] }),
        });
        return;
      }
      if (url.pathname === '/api/attachments/att-1' && request.method() === 'DELETE') {
        deletedId = 'att-1';
        attachments = [];
        await route.fulfill({ status: 204 });
        return;
      }
      await route.continue();
    });

    await signIn(page, 'jobcards2@jackys.com');
    await expect(page.getByRole('heading', { name: 'Service job cards' })).toBeVisible();
    await page.getByRole('button', { name: 'JBC-2026-00001' }).click();
    await expect(page.locator('#jobCardDetail')).toBeVisible();
    await expect(page.locator('#jobCardAttachmentsList')).toContainText('No attachments yet.');

    // Attachments live on the read-only Job card tab.
    await page.locator('#jobCardViewTabs [data-jc-view="view"]').click();
    await page.setInputFiles('#jobCardAttachmentFile', {
      name: 'inspection-photo.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4 test attachment'),
    });
    await page.getByRole('button', { name: 'Upload attachment' }).click();

    await expect(page.locator('#workspaceMessage')).toHaveText('Attachment uploaded.');
    await expect(page.locator('#jobCardAttachmentsList')).toContainText('inspection-photo.pdf');
    await expect(page.getByRole('link', { name: 'inspection-photo.pdf' })).toHaveAttribute(
      'href',
      '/api/attachments/att-1/download?sig=abc',
    );

    await page.getByRole('button', { name: 'Delete' }).click();
    await expect(page.locator('#workspaceMessage')).toHaveText('Attachment deleted.');
    await expect(page.locator('#jobCardAttachmentsList')).toContainText('No attachments yet.');
    expect(deletedId).toBe('att-1');
  });

  test('prints a service job card', async ({ page }) => {
    const completedJobCard = { ...openJobCard, status: 'Completed' };

    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (
        await routeCommonAuth(
          route,
          url,
          ['service_job_card.read'],
          'Job Card Viewer',
          'jobcards3@jackys.com',
        )
      )
        return;
      if (url.pathname === '/api/job-cards' && request.method() === 'GET') {
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            jobCards: [completedJobCard],
            pagination: { page: 1, pageSize: 50, total: 1, totalPages: 1 },
          }),
        });
        return;
      }
      if (url.pathname === '/api/job-cards/701' && request.method() === 'GET') {
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({ jobCard: completedJobCard, history: [] }),
        });
        return;
      }
      if (url.pathname === '/api/job-cards/701/attachments' && request.method() === 'GET') {
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({ attachments: [] }),
        });
        return;
      }
      await route.continue();
    });

    await signIn(page, 'jobcards3@jackys.com');
    await page.getByRole('button', { name: 'JBC-2026-00001' }).click();
    await expect(page.locator('#jobCardDetail')).toBeVisible();

    await page.context().addInitScript(() => {
      window.print = () => {};
    });
    const popupPromise = page.waitForEvent('popup');
    await page.getByRole('button', { name: 'Print', exact: true }).click();
    await page.locator('[data-print-choice="internal"]').click();
    const popup = await popupPromise;
    await popup.waitForLoadState('load').catch(() => {});
    await expect.poll(() => popup.content()).toContain('JBC-2026-00001');
    // The internal copy carries the amounts and the JDI logo.
    await expect.poll(() => popup.content()).toContain('Grand total (\u20C3)');
    await expect.poll(() => popup.content()).toContain('class="logo"');
  });
});

test.describe('workflow stepper', () => {
  const complaint = {
    id: '101',
    complaintReference: 'JSC-20260926-0001',
    customerType: 'B2C',
    customerName: 'Local Test Customer',
    contactNumber: '0500000000',
    description: 'Test complaint',
    status: 'Closed',
    cceNotes: '',
    submittedAt: '2026-09-26T08:00:00.000Z',
    updatedAt: '2026-09-26T08:00:00.000Z',
  };

  test('shows the current stage for a closed complaint and marks earlier stages done', async ({
    page,
  }) => {
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (
        await routeCommonAuth(
          route,
          url,
          ['complaints.read'],
          'Complaint Viewer',
          'stepper@jackys.com',
        )
      )
        return;
      if (url.pathname === '/api/complaints' && request.method() === 'GET') {
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({ complaints: [complaint] }),
        });
        return;
      }
      if (url.pathname === '/api/complaints/101' && request.method() === 'GET') {
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({ complaint, history: [] }),
        });
        return;
      }
      await route.continue();
    });

    await signIn(page, 'stepper@jackys.com');
    await page.getByRole('button', { name: 'JSC-20260926-0001' }).click();

    const stepper = page.locator('#workflowStepper');
    await expect(stepper.locator('.stepper-item.is-current .stepper-label')).toHaveText(
      'Completion',
    );
    const doneLabels = stepper.locator('.stepper-item.is-done .stepper-label');
    await expect(doneLabels).toHaveCount(3);
    await expect(doneLabels).toContainText(['Complaint', 'Scheduling', 'Job Card']);
  });

  test('shows a single cancelled marker for a cancelled complaint', async ({ page }) => {
    const cancelledComplaint = { ...complaint, status: 'Cancelled' };

    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (
        await routeCommonAuth(
          route,
          url,
          ['complaints.read'],
          'Complaint Viewer',
          'stepper2@jackys.com',
        )
      )
        return;
      if (url.pathname === '/api/complaints' && request.method() === 'GET') {
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({ complaints: [cancelledComplaint] }),
        });
        return;
      }
      if (url.pathname === '/api/complaints/101' && request.method() === 'GET') {
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({ complaint: cancelledComplaint, history: [] }),
        });
        return;
      }
      await route.continue();
    });

    await signIn(page, 'stepper2@jackys.com');
    await page.getByRole('button', { name: 'JSC-20260926-0001' }).click();

    const stepper = page.locator('#workflowStepper');
    await expect(stepper.locator('.stepper-item.is-cancelled .stepper-label')).toHaveText(
      'Cancelled',
    );
    await expect(stepper.locator('.stepper-item')).toHaveCount(1);
  });
});

test.describe('customer warranty-approval decision page', () => {
  const approval = {
    id: '1001',
    approvalReference: 'WA-2026-00001',
    itemDescription: 'Split AC unit',
    warrantyStatus: 'Out of Warranty',
    estimatedCost: 350,
    customerName: 'Warranty Customer',
    notes: null,
    status: 'Pending',
  };

  test('lets a customer approve a pending request without staff sign-in', async ({ page }) => {
    let decisionBody: unknown = null;

    await page.route('**/api/public/warranty-approvals/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (
        url.pathname === '/api/public/warranty-approvals/test-token' &&
        request.method() === 'GET'
      ) {
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({ approval }),
        });
        return;
      }
      if (
        url.pathname === '/api/public/warranty-approvals/test-token/decision' &&
        request.method() === 'POST'
      ) {
        decisionBody = request.postDataJSON();
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            approval: {
              ...approval,
              status: 'Approved',
              decidedAt: '2026-09-28T08:00:00.000Z',
              decidedByName: (decisionBody as { decidedByName: string }).decidedByName,
            },
          }),
        });
        return;
      }
      await route.continue();
    });

    await page.goto('/portal/approve.html?token=test-token');
    await expect(page.locator('#content')).toBeVisible();
    await expect(page.locator('#approvalReference')).toHaveText('WA-2026-00001');
    await expect(page.locator('#detailsGrid')).toContainText('Split AC unit');

    await page.getByRole('button', { name: 'Approve' }).click();
    await expect(page.locator('#decisionError')).toBeVisible();

    await page.locator('#decidedByName').fill('Jane Customer');
    await page.getByRole('button', { name: 'Approve' }).click();

    await expect(page.locator('#statusBanner')).toContainText('Approved by Jane Customer');
    expect(decisionBody).toEqual({ decision: 'Approved', decidedByName: 'Jane Customer' });
  });

  test('shows an error for a missing or invalid token', async ({ page }) => {
    await page.route('**/api/public/warranty-approvals/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (
        url.pathname === '/api/public/warranty-approvals/bad-token' &&
        request.method() === 'GET'
      ) {
        await route.fulfill({
          status: 404,
          contentType: 'application/problem+json',
          body: JSON.stringify({ detail: 'This approval link is no longer valid.' }),
        });
        return;
      }
      await route.continue();
    });

    await page.goto('/portal/approve.html?token=bad-token');
    await expect(page.locator('#errorState')).toHaveText('This approval link is no longer valid.');
    await expect(page.locator('#content')).toBeHidden();
  });
});
