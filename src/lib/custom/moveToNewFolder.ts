// ai-dvokat: request creating a new folder from a chat Move menu via Sidebar's existing FolderModal and createFolder.
import { writable } from 'svelte/store';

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
