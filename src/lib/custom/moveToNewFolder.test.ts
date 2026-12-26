// ai-dvokat: unit tests for unified folder creation from a chat's Move menu.
import { get } from 'svelte/store';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
	CASE_CREATE_TIMEOUT_MS,
	completeFolderCreation,
	moveToNewFolderRequest,
	openNewFolderCase,
	requestMoveChatToNewFolder,
	type PostCreateDeps
} from './moveToNewFolder';
import { CaseApiError, type CaseApi } from './case/api';

function makeDeps(overrides: Partial<PostCreateDeps> = {}): PostCreateDeps {
	return {
		folderId: 'folder-new',
		moveReq: null,
		expandFolder: vi.fn(async () => ({ ok: true })),
		hasFolder: vi.fn(() => false),
		refreshFolders: vi.fn(async () => undefined),
		revealFolders: vi.fn(),
		onError: vi.fn(),
		...overrides
	};
}

describe('requestMoveChatToNewFolder', () => {
	beforeEach(() => {
		moveToNewFolderRequest.set(null);
	});

	it('ignores empty chatId and stores valid request', () => {
		const moveChatHandler = vi.fn();
		requestMoveChatToNewFolder({ chatId: '', moveChatHandler });
		expect(get(moveToNewFolderRequest)).toBeNull();

		requestMoveChatToNewFolder({ chatId: 'chat-7', moveChatHandler });
		expect(get(moveToNewFolderRequest)).toEqual({ chatId: 'chat-7', moveChatHandler });
	});
});

describe('completeFolderCreation', () => {
	it('refreshes and reveals without expanding or moving for normal + creation', async () => {
		const deps = makeDeps({ moveReq: null });

		await completeFolderCreation(deps);

		expect(deps.expandFolder).not.toHaveBeenCalled();
		expect(deps.refreshFolders).toHaveBeenCalledTimes(1);
		expect(deps.revealFolders).toHaveBeenCalledTimes(1);
		expect(deps.onError).not.toHaveBeenCalled();
	});

	it('skips duplicate refreshFolders when moveChatHandler already refreshed the tree', async () => {
		const calls: string[] = [];
		let folderPresent = false;
		const deps = makeDeps({
			moveReq: {
				chatId: 'chat-1',
				moveChatHandler: vi.fn(async (chatId, folderId) => {
					calls.push(`move:${chatId}->${folderId}`);
					folderPresent = true;
				})
			},
			expandFolder: vi.fn(async (id) => {
				calls.push(`expand:${id}`);
			}),
			hasFolder: vi.fn(() => folderPresent),
			refreshFolders: vi.fn(async () => {
				calls.push('refresh');
			}),
			revealFolders: vi.fn(() => {
				calls.push('reveal');
			})
		});

		await completeFolderCreation(deps);

		expect(calls).toEqual(['expand:folder-new', 'move:chat-1->folder-new', 'reveal']);
		expect(deps.refreshFolders).not.toHaveBeenCalled();
		expect(deps.onError).not.toHaveBeenCalled();
	});

	it('refreshes once when moveChatHandler does not populate the new folder', async () => {
		const calls: string[] = [];
		const deps = makeDeps({
			moveReq: {
				chatId: 'chat-2',
				moveChatHandler: vi.fn(async (chatId, folderId) => {
					calls.push(`move:${chatId}->${folderId}`);
				})
			},
			expandFolder: vi.fn(async (id) => {
				calls.push(`expand:${id}`);
			}),
			hasFolder: vi.fn(() => false),
			refreshFolders: vi.fn(async () => {
				calls.push('refresh');
			}),
			revealFolders: vi.fn(() => {
				calls.push('reveal');
			})
		});

		await completeFolderCreation(deps);

		expect(calls).toEqual(['expand:folder-new', 'move:chat-2->folder-new', 'refresh', 'reveal']);
		expect(deps.onError).not.toHaveBeenCalled();
	});

	it('continues cleanly when expandFolder rejects', async () => {
		const moveChatHandler = vi.fn(async () => undefined);
		const deps = makeDeps({
			moveReq: { chatId: 'chat-3', moveChatHandler },
			expandFolder: vi.fn(async () => {
				throw new Error('expand failed');
			})
		});

		await completeFolderCreation(deps);

		expect(moveChatHandler).toHaveBeenCalledWith('chat-3', 'folder-new');
		expect(deps.refreshFolders).toHaveBeenCalledTimes(1);
		expect(deps.revealFolders).toHaveBeenCalledTimes(1);
		expect(deps.onError).not.toHaveBeenCalled();
	});

	it('catches moveChatHandler errors and still refreshes and reveals', async () => {
		const deps = makeDeps({
			moveReq: {
				chatId: 'chat-4',
				moveChatHandler: vi.fn(async () => {
					throw new Error('move failed');
				})
			}
		});

		await expect(completeFolderCreation(deps)).resolves.toBeUndefined();
		expect(deps.onError).toHaveBeenCalledWith('Error: move failed');
		expect(deps.refreshFolders).toHaveBeenCalledTimes(1);
		expect(deps.revealFolders).toHaveBeenCalledTimes(1);
	});

	it('catches refreshFolders errors after creation so FolderModal can close and reset loading', async () => {
		const deps = makeDeps({
			refreshFolders: vi.fn(async () => {
				throw new Error('refresh failed');
			})
		});

		await expect(completeFolderCreation(deps)).resolves.toBeUndefined();
		expect(deps.onError).toHaveBeenCalledWith('Error: refresh failed');
		expect(deps.revealFolders).toHaveBeenCalledTimes(1);
	});
});

describe('openNewFolderCase', () => {
	const makeApi = (post: CaseApi['post']) =>
		({
			base: '/legal-tools',
			url: (p: string) => `/legal-tools/${p}`,
			request: vi.fn(),
			get: vi.fn(),
			download: vi.fn(),
			post
		}) as CaseApi;

	it('creates case with 15s timeout and navigates when shouldNavigate is true', async () => {
		const post = vi.fn(async () => ({ case_id: 1, created: true }));
		const navigate = vi.fn();
		const onError = vi.fn();

		const ok = await openNewFolderCase('f/1', {
			customUi: undefined,
			api: makeApi(post),
			shouldNavigate: () => true,
			navigate,
			onError
		});

		expect(ok).toBe(true);
		expect(post).toHaveBeenCalledWith('api/cases/f%2F1', undefined, {
			timeoutMs: CASE_CREATE_TIMEOUT_MS
		});
		expect(CASE_CREATE_TIMEOUT_MS).toBe(15_000);
		expect(navigate).toHaveBeenCalledWith('/case/f%2F1');
		expect(onError).not.toHaveBeenCalled();
	});

	it('skips navigation when shouldNavigate returns false', async () => {
		const post = vi.fn(async () => ({ case_id: 2, created: true }));
		const navigate = vi.fn();
		const onError = vi.fn();

		const ok = await openNewFolderCase('f-2', {
			customUi: undefined,
			api: makeApi(post),
			shouldNavigate: () => false,
			navigate,
			onError
		});

		expect(ok).toBe(true);
		expect(post).toHaveBeenCalledTimes(1);
		expect(navigate).not.toHaveBeenCalled();
		expect(onError).not.toHaveBeenCalled();
	});

	it('formats 503 detail and no-detail errors cleanly without .: punctuation', async () => {
		const errors: string[] = [];
		const navigate = vi.fn();

		const ok503 = await openNewFolderCase('f-3', {
			customUi: undefined,
			api: makeApi(async () => {
				throw new CaseApiError(503, 'unavailable', 'сервис недоступен');
			}),
			shouldNavigate: () => true,
			navigate,
			onError: (msg) => errors.push(msg)
		});
		expect(ok503).toBe(false);
		expect(errors[0]).toBe(
			'Папка создана, но не удалось завести дело: сервис недоступен. Откройте «Дела» и нажмите «Завести дело».'
		);

		const okNet = await openNewFolderCase('f-4', {
			customUi: undefined,
			api: makeApi(async () => {
				throw new CaseApiError(0, 'network');
			}),
			shouldNavigate: () => true,
			navigate,
			onError: (msg) => errors.push(msg)
		});
		expect(okNet).toBe(false);
		expect(errors[1]).toBe(
			'Папка создана, но не удалось завести дело. Откройте «Дела» и нажмите «Завести дело».'
		);
		expect(navigate).not.toHaveBeenCalled();
	});

	it('catches navigate rejection cleanly without throwing', async () => {
		const onError = vi.fn();

		const ok = await openNewFolderCase('f-5', {
			customUi: undefined,
			api: makeApi(async () => ({ case_id: 5, created: true })),
			shouldNavigate: () => true,
			navigate: async () => {
				throw new Error('chunk load failed');
			},
			onError
		});

		expect(ok).toBe(false);
		expect(onError).toHaveBeenCalledWith(
			'Папка создана, но не удалось завести дело. Откройте «Дела» и нажмите «Завести дело».'
		);
	});
});
