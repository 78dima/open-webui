// ai-dvokat: request creating a new folder from a chat Move menu via Sidebar's existing FolderModal and createFolder.
import { writable } from 'svelte/store';
import { CaseApiError, createCaseApi, type CaseApi } from './case/api';
import ru from './locales/ru-RU.json';

export type MoveChatHandler = (chatId: string, folderId: string | null) => unknown | Promise<unknown>;

export type MoveToNewFolderRequest = {
	chatId: string;
	moveChatHandler: MoveChatHandler;
};

export type PostCreateDeps = {
	folderId: string;
	moveReq?: MoveToNewFolderRequest | null;
	expandFolder: (folderId: string) => Promise<unknown>;
	hasFolder: (folderId: string) => boolean;
	refreshFolders: () => Promise<unknown>;
	revealFolders: () => void;
	onError: (message: string) => void;
};

export const moveToNewFolderRequest = writable<MoveToNewFolderRequest | null>(null);

export const requestMoveChatToNewFolder = (req: MoveToNewFolderRequest) => {
	if (req.chatId) moveToNewFolderRequest.set(req);
};

export async function completeFolderCreation(deps: PostCreateDeps): Promise<void> {
	if (deps.moveReq) {
		await Promise.resolve(deps.expandFolder(deps.folderId)).catch(() => null);
		try {
			await deps.moveReq.moveChatHandler(deps.moveReq.chatId, deps.folderId);
		} catch (error) {
			deps.onError(`${error}`);
		}
	}

	// ChatItem and FolderChatMenu already refresh folders inside moveChatHandler; skip a second fetch.
	if (!deps.moveReq || !deps.hasFolder(deps.folderId)) {
		try {
			await deps.refreshFolders();
		} catch (error) {
			deps.onError(`${error}`);
		}
	}

	deps.revealFolders();
}

export const CASE_CREATE_TIMEOUT_MS = 15_000;

export function formatCreateCaseError(detail = ''): string {
	const clean = detail.trim();
	return `${ru.case_page.create_case_failed}${clean ? `: ${clean}` : ''}. ${ru.case_page.create_case_failed_hint}`;
}

export async function openNewFolderCase(
	folderId: string,
	deps: {
		customUi: unknown;
		shouldNavigate: () => boolean;
		navigate: (href: string) => void | Promise<void>;
		onError: (message: string) => void;
		api?: CaseApi;
	}
): Promise<boolean> {
	const api = deps.api ?? createCaseApi(deps.customUi);
	const encoded = encodeURIComponent(folderId);
	try {
		await api.post(`api/cases/${encoded}`, undefined, { timeoutMs: CASE_CREATE_TIMEOUT_MS });
	} catch (error) {
		const detail = error instanceof CaseApiError && error.message ? error.message : '';
		deps.onError(formatCreateCaseError(detail));
		return false;
	}
	if (deps.shouldNavigate()) {
		try {
			await deps.navigate(`/case/${encoded}`);
		} catch {
			deps.onError(formatCreateCaseError());
			return false;
		}
	}
	return true;
}
