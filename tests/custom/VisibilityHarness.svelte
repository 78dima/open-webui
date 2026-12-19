<script lang="ts">
	import { config, user } from './stores';
	import Visibility from '../../src/lib/components/custom/Visibility.svelte';
	import { hideFor, hideSettingsTab } from '../../src/lib/custom/visibility';
</script>

<Visibility />
<a href="/workspace/tools">Tools</a><a href="/workspace/functions">Functions</a><a
	href="/workspace/prompts">Prompts</a
>
<a href="/workspace/knowledge">Knowledge</a><a href="/workspace/skills">Skills</a>
<button id="temporary-chat-button">Temporary chat</button>
{#if !hideSettingsTab('about', $config?.custom_ui, $user?.role)}<button>About</button>{/if}
{#if !hideFor($config?.custom_ui, $user?.role, 'integrations')}<button>Integrations</button>{/if}
{#if !hideFor($config?.custom_ui, $user?.role, 'tech_ui')}<button>Tech UI</button>{/if}
