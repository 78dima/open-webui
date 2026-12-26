import { test, expect, type Page } from '@playwright/test';

type FolderRow = {
	id: string;
	name: string;
	parent_id: string | null;
	user_id: string;
	is_expanded: boolean;
	updated_at: number;
	data: Record<string, any>;
	meta: Record<string, any>;
};

type ChatRow = {
	id: string;
	title: string;
	user_id: string;
	folder_id: string | null;
	archived: boolean;
	pinned: boolean;
	updated_at: number;
	created_at: number;
	last_read_at: number;
	meta: Record<string, any>;
};

type MockOpts = {
	folders?: FolderRow[];
	chats?: ChatRow[];
	onCreateFolder?: (route: any, body: any) => Promise<void> | void;
};

async function setupApi(page: Page, opts: MockOpts = {}) {
	const state = {
		folders: [...(opts.folders ?? [])],
		chats: [...(opts.chats ?? [])],
		nextFolderId: 1,
		counts: {
			getFolders: 0,
			createFolder: 0,
			expandFolder: 0,
			moveChat: 0
		},
		moveCalls: [] as Array<{ chatId: string; folderId: string | null }>
	};

	await page.addInitScript(() => {
		localStorage.clear();
		localStorage.setItem('sidebar', 'true');
		localStorage.setItem('sidebar-folders-folder-state', 'false');
		localStorage.setItem('sidebar-chats-folder-state', 'true');
	});

	await page.route('**/api/v1/**', async (route) => {
		const req = route.request();
		const url = new URL(req.url());
		const path = url.pathname;
		const method = req.method();

		if (path === '/api/v1/folders/' && method === 'GET') {
			state.counts.getFolders += 1;
			return route.fulfill({ json: state.folders });
		}
		if (path === '/api/v1/folders/' && method === 'POST') {
			state.counts.createFolder += 1;
			const body = req.postDataJSON();
			if (opts.onCreateFolder) {
				await opts.onCreateFolder(route, body);
				return;
			}
			const created: FolderRow = {
				id: `folder-${state.nextFolderId++}`,
				name: body.name,
				parent_id: body.parent_id ?? null,
				user_id: 'u1',
				is_expanded: false,
				updated_at: Math.floor(Date.now() / 1000),
				data: body.data ?? {},
				meta: body.meta ?? {}
			};
			state.folders = [created, ...state.folders];
			return route.fulfill({ json: created });
		}
		const expandMatch = path.match(/^\/api\/v1\/folders\/([^/]+)\/update\/expanded$/);
		if (expandMatch && method === 'POST') {
			state.counts.expandFolder += 1;
			const body = req.postDataJSON();
			const target = state.folders.find((f) => f.id === expandMatch[1]);
			if (target) target.is_expanded = !!body.is_expanded;
			return route.fulfill({ json: target ?? null });
		}
		const pageNum = Number(url.searchParams.get('page') ?? '1');
		const folderChatsMatch = path.match(/^\/api\/v1\/folders\/([^/]+)\/shared\/chats$/);
		if (folderChatsMatch && method === 'GET') {
			const folderId = folderChatsMatch[1];
			const items = state.chats.filter((c) => c.folder_id === folderId);
			return route.fulfill({
				json: { chats: pageNum > 1 ? [] : items, total: items.length, has_more: false }
			});
		}
		const chatFolderListMatch = path.match(/^\/api\/v1\/chats\/folder\/([^/]+)\/list$/);
		if (chatFolderListMatch && method === 'GET') {
			const folderId = chatFolderListMatch[1];
			return route.fulfill({
				json: pageNum > 1 ? [] : state.chats.filter((c) => c.folder_id === folderId)
			});
		}
		if (path === '/api/v1/chats/' && method === 'GET') {
			return route.fulfill({
				json: pageNum > 1 ? [] : state.chats.filter((c) => !c.folder_id)
			});
		}
		if (path === '/api/v1/chats/pinned' && method === 'GET') {
			return route.fulfill({ json: state.chats.filter((c) => c.pinned) });
		}
		const moveMatch = path.match(/^\/api\/v1\/chats\/([^/]+)\/folder$/);
		if (moveMatch && method === 'POST') {
			state.counts.moveChat += 1;
			const body = req.postDataJSON();
			const id = moveMatch[1];
			state.moveCalls.push({ chatId: id, folderId: body.folder_id ?? null });
			const chat = state.chats.find((c) => c.id === id);
			if (chat) {
				chat.folder_id = body.folder_id ?? null;
				if (chat.folder_id) chat.archived = false;
			}
			return route.fulfill({ json: chat ?? null });
		}
		const pinStatusMatch = path.match(/^\/api\/v1\/chats\/([^/]+)\/pinned$/);
		if (pinStatusMatch && method === 'GET') {
			return route.fulfill({ json: false });
		}
		if (path === '/api/v1/chats/all/tags' && method === 'GET') return route.fulfill({ json: [] });
		if (path === '/api/v1/pins/' && method === 'GET') return route.fulfill({ json: [] });
		if (path === '/api/v1/teams/' && method === 'GET') return route.fulfill({ json: [] });
		if (path === '/api/v1/channels/' && method === 'GET') return route.fulfill({ json: [] });
		return route.fulfill({ json: [] });
	});

	return state;
}

const makeChat = (id: string, title: string, folder_id: string | null = null): ChatRow => ({
	id,
	title,
	user_id: 'u1',
	folder_id,
	archived: false,
	pinned: false,
	updated_at: 1700000000,
	created_at: 1700000000,
	last_read_at: 1700000000,
	meta: {}
});

const openHarness = async (page: Page) => {
	await page.goto('/?move-to-new-folder');
	await page.waitForFunction(() => Boolean((window as any).moveHarness));
};

test('creates first folder from sidebar ChatMenu without duplicate GET /folders/', async ({ page }) => {
	const state = await setupApi(page, { chats: [makeChat('chat-1', 'Договор поставки')] });
	await openHarness(page);
	await expect(page.locator('#sidebar-chat-menu-chat-1')).toBeVisible();
	await expect.poll(() => state.counts.getFolders).toBeGreaterThanOrEqual(1);

	const getFoldersBefore = state.counts.getFolders;
	await page.locator('#sidebar-chat-menu-chat-1').click();
	await page.getByRole('menuitem', { name: 'Move' }).click();
	await page.getByRole('menuitem', { name: 'New Folder' }).click();

	const dialog = page.getByRole('dialog', { name: 'Create Folder' });
	await expect(dialog).toBeVisible();
	await dialog.locator('#folder-name').fill('Сделка А');
	await dialog.locator('button[type="submit"]').click();

	await expect(dialog).toBeHidden();
	await expect.poll(() => state.counts.createFolder).toBe(1);
	await expect.poll(() => state.counts.expandFolder).toBe(1);
	await expect.poll(() => state.moveCalls).toEqual([{ chatId: 'chat-1', folderId: 'folder-1' }]);
	await expect.poll(() => state.counts.getFolders - getFoldersBefore).toBe(1);
	await expect(page.locator('#sidebar-folders-content')).toContainText('Сделка А');
	await expect(page.locator('#sidebar-folders-content')).toContainText('Договор поставки');
});

test('moves chat from an existing folder to a new folder via top Navbar Menu', async ({ page }) => {
	const existing: FolderRow = {
		id: 'folder-old',
		name: 'Старая папка',
		parent_id: null,
		user_id: 'u1',
		is_expanded: true,
		updated_at: 1700000000,
		data: {},
		meta: {}
	};
	const state = await setupApi(page, {
		folders: [existing],
		chats: [makeChat('chat-2', 'Претензия', 'folder-old')]
	});
	await openHarness(page);
	await expect.poll(() => state.counts.getFolders).toBeGreaterThanOrEqual(1);
	await page.evaluate(() =>
		(window as any).moveHarness.setNavbarChat({
			id: 'chat-2',
			title: 'Претензия',
			folder_id: 'folder-old'
		})
	);
	await expect(page.locator('#navbar-chat-menu-button')).toBeVisible();

	const getFoldersBefore = state.counts.getFolders;
	await page.locator('#navbar-chat-menu-button').click();
	await page.getByRole('menuitem', { name: 'Move' }).click();
	await expect(page.getByRole('menuitem', { name: 'New Folder' })).toBeVisible();
	await expect(page.getByRole('menuitem', { name: 'No folder' })).toBeVisible();
	await expect(page.getByRole('menuitem', { name: 'Старая папка' })).toBeVisible();
	await page.getByRole('menuitem', { name: 'New Folder' }).click();

	const dialog = page.getByRole('dialog', { name: 'Create Folder' });
	await expect(dialog).toBeVisible();
	await dialog.locator('#folder-name').fill('Новая папка дела');
	await dialog.locator('button[type="submit"]').click();

	await expect(dialog).toBeHidden();
	await expect.poll(() => state.moveCalls).toEqual([{ chatId: 'chat-2', folderId: 'folder-1' }]);
	await expect.poll(() => state.counts.getFolders - getFoldersBefore).toBe(1);
	await expect.poll(() => page.evaluate(() => (window as any).moveHarness.getNavbarChatFolderId())).toBe(
		'folder-1'
	);
});

test('handles cancel, reopen, empty name, network abort toast (F3), and retry', async ({ page }) => {
	let failNext = true;
	const state = await setupApi(page, {
		chats: [makeChat('chat-1', 'Чат проверки')],
		onCreateFolder: async (route, body) => {
			if (failNext) {
				failNext = false;
				return route.abort('failed');
			}
			const created: FolderRow = {
				id: `folder-${state.nextFolderId++}`,
				name: body.name,
				parent_id: body.parent_id ?? null,
				user_id: 'u1',
				is_expanded: false,
				updated_at: Math.floor(Date.now() / 1000),
				data: body.data ?? {},
				meta: body.meta ?? {}
			};
			state.folders = [created, ...state.folders];
			return route.fulfill({ json: created });
		}
	});
	await openHarness(page);

	await page.locator('#sidebar-chat-menu-chat-1').click();
	await page.getByRole('menuitem', { name: 'Move' }).click();
	await page.getByRole('menuitem', { name: 'New Folder' }).click();
	const dialog = page.getByRole('dialog', { name: 'Create Folder' });
	await expect(dialog).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(dialog).toBeHidden();

	await page.locator('#sidebar-chat-menu-chat-1').click();
	await page.getByRole('menuitem', { name: 'Move' }).click();
	await page.getByRole('menuitem', { name: 'New Folder' }).click();
	await expect(dialog).toBeVisible();

	await dialog.locator('#folder-name').fill('   ');
	await dialog.locator('button[type="submit"]').click();
	await expect(page.getByText('Folder name cannot be empty.')).toBeVisible();
	await expect(dialog).toBeVisible();
	expect(state.counts.createFolder).toBe(0);

	await dialog.locator('#folder-name').fill('После сбоя');
	await dialog.locator('button[type="submit"]').click();
	await expect(page.getByText('Failed to create folder')).toBeVisible();
	await expect(dialog).toBeVisible();
	expect(state.moveCalls).toHaveLength(0);

	await dialog.locator('button[type="submit"]').click();
	await expect(dialog).toBeHidden();
	await expect.poll(() => state.moveCalls).toEqual([{ chatId: 'chat-1', folderId: 'folder-1' }]);
});

test('normal creation via sidebar + does not move a previously cancelled chat', async ({ page }) => {
	const state = await setupApi(page, { chats: [makeChat('chat-1', 'Обычный чат')] });
	await openHarness(page);

	await page.locator('#sidebar-chat-menu-chat-1').click();
	await page.getByRole('menuitem', { name: 'Move' }).click();
	await page.getByRole('menuitem', { name: 'New Folder' }).click();
	const dialog = page.getByRole('dialog', { name: 'Create Folder' });
	await expect(dialog).toBeVisible();
	await dialog.getByRole('button', { name: 'Close' }).click();
	await expect(dialog).toBeHidden();

	await page.getByRole('button', { name: 'New Folder' }).click();
	await expect(dialog).toBeVisible();
	await dialog.locator('#folder-name').fill('Просто папка');
	await dialog.locator('button[type="submit"]').click();

	await expect(dialog).toBeHidden();
	await expect.poll(() => state.counts.createFolder).toBe(1);
	expect(state.moveCalls).toHaveLength(0);
	expect(state.counts.expandFolder).toBe(0);
});

test('prevents close/reopen race from closing the second chat modal (F5)', async ({ page }) => {
	let releaseFirst!: () => void;
	const firstGate = new Promise<void>((resolve) => {
		releaseFirst = resolve;
	});
	let first = true;

	const state = await setupApi(page, {
		chats: [makeChat('chat-a', 'Чат А'), makeChat('chat-b', 'Чат Б')],
		onCreateFolder: async (route, body) => {
			if (first) {
				first = false;
				await firstGate;
			}
			const created: FolderRow = {
				id: `folder-${state.nextFolderId++}`,
				name: body.name,
				parent_id: body.parent_id ?? null,
				user_id: 'u1',
				is_expanded: false,
				updated_at: Math.floor(Date.now() / 1000),
				data: body.data ?? {},
				meta: body.meta ?? {}
			};
			state.folders = [created, ...state.folders];
			return route.fulfill({ json: created });
		}
	});
	await openHarness(page);

	await page.locator('#sidebar-chat-menu-chat-a').click();
	await page.getByRole('menuitem', { name: 'Move' }).click();
	await page.getByRole('menuitem', { name: 'New Folder' }).click();
	const dialogA = page.getByRole('dialog', { name: 'Create Folder' });
	await dialogA.locator('#folder-name').fill('Папка А');
	await dialogA.locator('button[type="submit"]').click();
	await expect.poll(() => state.counts.createFolder).toBe(1);

	await dialogA.getByRole('button', { name: 'Close' }).click();
	await expect(dialogA).toBeHidden();

	await page.locator('#sidebar-chat-menu-chat-b').click();
	await page.getByRole('menuitem', { name: 'Move' }).click();
	await page.getByRole('menuitem', { name: 'New Folder' }).click();
	const dialogB = page.getByRole('dialog', { name: 'Create Folder' });
	await expect(dialogB).toBeVisible();
	await expect(dialogB.locator('button[type="submit"]')).toBeEnabled();
	await dialogB.locator('#folder-name').fill('Папка Б');

	releaseFirst();
	await expect.poll(() => state.moveCalls.some((c) => c.chatId === 'chat-a')).toBe(true);
	await page.waitForTimeout(150);
	await expect(dialogB).toBeVisible();
	await expect(dialogB.locator('#folder-name')).toHaveValue('Папка Б');
	await expect(dialogB.locator('button[type="submit"]')).toBeEnabled();

	await dialogB.locator('button[type="submit"]').click();
	await expect(dialogB).toBeHidden();
	await expect.poll(() => state.moveCalls.some((c) => c.chatId === 'chat-b' && c.folderId === 'folder-2')).toBe(
		true
	);
});

test('hides New Folder and Move when folders permission is disabled', async ({ page }) => {
	await setupApi(page, { chats: [makeChat('chat-1', 'Чат без папок')] });
	await openHarness(page);
	await page.evaluate(() => (window as any).moveHarness.setFoldersEnabled(false));

	await page.locator('#sidebar-chat-menu-chat-1').click();
	await expect(page.getByRole('menuitem', { name: 'Move' })).toHaveCount(0);
	await page.keyboard.press('Escape');

	await page.locator('#navbar-chat-menu-button').click();
	await expect(page.getByRole('menuitem', { name: 'Move' })).toHaveCount(0);
});

test('sidebar Cases + button creates folder and case, handles 503 cleanly, and respects folder permission', async ({
	page
}) => {
	const caseCalls: Array<{ path: string; xAiCase: string | undefined }> = [];
	let caseStatus = 201;
	let delayFolder: Promise<void> | null = null;
	let delayCase: Promise<void> | null = null;

	const state = await setupApi(page, {
		onCreateFolder: async (route, body) => {
			if (delayFolder) {
				const gate = delayFolder;
				delayFolder = null;
				await gate;
			}
			const created: FolderRow = {
				id: `folder-${state.nextFolderId++}`,
				name: body.name,
				parent_id: body.parent_id ?? null,
				user_id: 'u1',
				is_expanded: false,
				updated_at: Math.floor(Date.now() / 1000),
				data: body.data ?? {},
				meta: body.meta ?? {}
			};
			state.folders = [created, ...state.folders];
			return route.fulfill({ json: created });
		}
	});
	await page.route('**/legal-tools/api/cases/**', async (route) => {
		const req = route.request();
		const path = new URL(req.url()).pathname;
		if (path === '/legal-tools/api/cases/access' && req.method() === 'GET') {
			return route.fulfill({ json: { case: true } });
		}
		if (req.method() === 'POST') {
			caseCalls.push({ path, xAiCase: req.headers()['x-ai-case'] });
			if (delayCase) {
				const gate = delayCase;
				delayCase = null;
				await gate;
			}
			if (caseStatus === 201) {
				return route.fulfill({ status: 201, json: { case_id: 1, created: true } });
			}
			return route.fulfill({
				status: caseStatus,
				json: { detail: 'Сервис дел временно недоступен' }
			});
		}
		return route.fulfill({ status: 404, json: {} });
	});

	await openHarness(page);
	await page.evaluate(() => (window as any).moveHarness.setCaseEnabled(true));

	const addBtn = page.getByTestId('custom-cases-add-folder');
	await expect(addBtn).toBeVisible();
	await expect(addBtn).toHaveAttribute('aria-label', 'Создать папку для дела');

	// Clicking + opens FolderModal without navigating to /case
	await addBtn.click();
	const dialog = page.getByRole('dialog', { name: 'Create Folder' });
	await expect(dialog).toBeVisible();
	expect(await page.evaluate(() => (window as any).__goto ?? [])).toEqual([]);

	// Happy path: creates folder, creates case with X-Ai-Case: 1, navigates to /case/folder-1
	await dialog.locator('#folder-name').fill('Дело Иванова');
	await dialog.locator('button[type="submit"]').click();
	await expect(dialog).toBeHidden();
	await expect.poll(() => caseCalls.length).toBe(1);
	expect(caseCalls[0]).toEqual({ path: '/legal-tools/api/cases/folder-1', xAiCase: '1' });
	expect(await page.evaluate(() => (window as any).__goto ?? [])).toEqual(['/case/folder-1']);
	await expect(page.getByText('Дело Иванова')).toBeVisible();

	// 503 on case creation: modal still closes (no duplicate-submit trap), stays in chat, shows clean toast text
	await page.evaluate(() => {
		(window as any).__goto = [];
	});
	caseStatus = 503;
	await addBtn.click();
	const dialog2 = page.getByRole('dialog', { name: 'Create Folder' });
	await expect(dialog2).toBeVisible();
	await dialog2.locator('#folder-name').fill('Дело при сбое');
	await dialog2.locator('button[type="submit"]').click();
	await expect(dialog2).toBeHidden();
	await expect.poll(() => caseCalls.length).toBe(2);
	expect(caseCalls[1]).toEqual({ path: '/legal-tools/api/cases/folder-2', xAiCase: '1' });
	expect(await page.evaluate(() => (window as any).__goto ?? [])).toEqual([]);
	await expect(page.getByText('Дело при сбое')).toBeVisible();
	await expect(
		page.getByText(
			'Папка создана, но не удалось завести дело: Сервис дел временно недоступен. Откройте «Дела» и нажмите «Завести дело».'
		)
	).toBeVisible();

	// Closing modal while POST /api/v1/folders/ is in flight must not call POST /api/cases/
	let releaseFolder!: () => void;
	delayFolder = new Promise<void>((resolve) => {
		releaseFolder = resolve;
	});
	await addBtn.click();
	const dialog3 = page.getByRole('dialog', { name: 'Create Folder' });
	await dialog3.locator('#folder-name').fill('Отменённая папка');
	await dialog3.locator('button[type="submit"]').click();
	await expect.poll(() => state.counts.createFolder).toBe(3);
	await dialog3.getByRole('button', { name: 'Close' }).click();
	await expect(dialog3).toBeHidden();
	releaseFolder();
	await expect(page.getByText('Отменённая папка')).toBeVisible();
	expect(caseCalls).toHaveLength(2);
	expect(await page.evaluate(() => (window as any).__goto ?? [])).toEqual([]);

	// Closing modal while POST /api/cases/ is in flight must not navigate after it resolves
	caseStatus = 201;
	let releaseCase!: () => void;
	delayCase = new Promise<void>((resolve) => {
		releaseCase = resolve;
	});
	await addBtn.click();
	const dialog4 = page.getByRole('dialog', { name: 'Create Folder' });
	await dialog4.locator('#folder-name').fill('Отменённый переход');
	await dialog4.locator('button[type="submit"]').click();
	await expect.poll(() => caseCalls.length).toBe(3);
	await dialog4.getByRole('button', { name: 'Close' }).click();
	await expect(dialog4).toBeHidden();
	releaseCase();
	await page.waitForTimeout(150);
	expect(await page.evaluate(() => (window as any).__goto ?? [])).toEqual([]);

	// Folders disabled: + button disappears while Cases link remains visible
	await page.evaluate(() => (window as any).moveHarness.setFoldersEnabled(false));
	await expect(addBtn).toHaveCount(0);
	await expect(page.getByTestId('custom-cases-link')).toBeVisible();
});
