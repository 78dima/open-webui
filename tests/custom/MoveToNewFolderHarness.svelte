<script lang="ts">
	import { setContext } from 'svelte';
	import { writable } from 'svelte/store';
	import { toast } from 'svelte-sonner';
	import Toaster from '../../src/lib/components/common/Toaster.svelte';
	import Sidebar from '../../src/lib/components/layout/Sidebar.svelte';
	import NavbarMenu from '../../src/lib/components/layout/Navbar/Menu.svelte';
	import { updateChatFolderIdById } from '../../src/lib/apis/chats';
	import { refreshChatList, refreshFolderChatLists } from '../../src/lib/stores/chatList';
	import { updateFolderChatLists } from '../../src/lib/stores/folderStates';
	import { canUseFolders, chatId, config, user } from './stores';

	const i18n = writable({ t: (s: string) => s });
	setContext('i18n', i18n);

	canUseFolders.set(true);
	config.set({ features: { enable_folders: true, enable_channels: false, enable_tool_servers: false } });
	user.set({
		id: 'u1',
		name: 'Юрист',
		role: 'user',
		permissions: { features: { folders: true }, chat: { share: true, export: true, import: true, delete: true } }
	});

	let activeChat: any = {
		id: 'chat-1',
		title: 'Первый чат',
		archived: false,
		folder_id: null,
		meta: { tags: [] },
		chat: { title: 'Первый чат', history: { currentId: null, messages: {} }, messages: [] }
	};

	const moveChatHandler = async (id: string, folderId: string | null) => {
		if (!id) {
			toast.error('Failed to move chat');
			return;
		}
		const res = await updateChatFolderIdById('', id, folderId).catch((error) => {
			toast.error(`${error}`);
			return null;
		});
		if (res) {
			if (activeChat?.id === id) activeChat = { ...activeChat, folder_id: res.folder_id ?? folderId };
			updateFolderChatLists(res, folderId);
			await refreshChatList('', { refreshPinned: true });
			await refreshFolderChatLists();
			toast.success('Chat moved successfully');
		}
	};

	(window as any).moveHarness = {
		setNavbarChat: (next: { id: string; title: string; folder_id: string | null }) => {
			chatId.set(next.id);
			activeChat = {
				id: next.id,
				title: next.title,
				archived: false,
				folder_id: next.folder_id,
				meta: { tags: [] },
				chat: { title: next.title, history: { currentId: null, messages: {} }, messages: [] }
			};
		},
		setFoldersEnabled: (enabled: boolean) => {
			canUseFolders.set(enabled);
			config.update((c) => ({ ...c, features: { ...c?.features, enable_folders: enabled } }));
			user.update((u) => ({
				...u,
				permissions: { ...u.permissions, features: { folders: enabled } }
			}));
		},
		setCaseEnabled: (enabled: boolean) => {
			config.update((c) => ({ ...c, custom_ui: { ...c?.custom_ui, case: enabled } }));
		},
		getNavbarChatFolderId: () => activeChat?.folder_id ?? null
	};
</script>

<Toaster />
<div style="display:flex;gap:24px;padding:16px;align-items:flex-start;">
	<div style="width:280px;">
		<Sidebar />
	</div>
	<div>
		<NavbarMenu
			chat={activeChat}
			shareHandler={() => {}}
			renameHandler={() => {}}
			{moveChatHandler}
			archiveChatHandler={() => {}}
			deleteChatHandler={() => {}}
		>
			<button id="navbar-chat-menu-button" type="button">Chat actions</button>
		</NavbarMenu>
	</div>
</div>

<style>
	:global(svg) {
		width: 14px;
		height: 14px;
		flex-shrink: 0;
	}
	:global(.hidden) {
		display: none !important;
	}
	:global(.pointer-events-none) {
		pointer-events: none !important;
	}
	:global(.modal) {
		position: fixed;
		inset: 0;
		z-index: 9999;
		display: flex;
		align-items: center;
		justify-content: center;
		background: rgba(0, 0, 0, 0.35);
	}
	:global(.modal > div) {
		background: #fff;
		padding: 16px;
		border-radius: 12px;
	}
	:global(#sidebar-chat-group) {
		display: flex;
		align-items: center;
		justify-content: space-between;
		height: 32px;
	}
	:global(#sidebar-chat-item),
	:global(#sidebar-chat-item a) {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
		flex: 1;
	}
</style>
