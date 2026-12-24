// @ts-check
import { readFileSync } from 'node:fs';
import { defineConfig } from 'astro/config';
import { createObsidianDocsConfig } from './src/obsidian-guide-theme/config/createObsidianDocsConfig.ts';

// The MkDocs site had two pages, / and /get-started/, and those URLs still
// work. Its section anchors now live on their own pages, so this sends old
// #fragment links to the new home of each section before the page renders.
const movedFragments = {
	'/': {
		'ai-assistant': '/assistant/',
		'toggle-ai-assistant-listening': '/assistant/#start-and-stop',
		write: '/write/',
		'create-note': '/create-notes/',
		edit: '/edit-notes/',
		transcription: '/transcribe/',
		'transcription-model': '/models-and-usage/#transcription-model',
		transcribe: '/transcribe/',
		'utility-commands': '/commands/',
		'cancel-ongoing-operation': '/commands/#commands',
		'silence-detection': '/transcribe/#stop-after-silence',
		'tips-for-using-auralite': '/assistant/#tips',
	},
	'/get-started/': {
		installation: '#install',
		'option-1-install-via-brat-recommended': '#install-with-brat',
		'option-2-manual-installation': '#install-manually',
		'initial-setup': '#add-your-openai-api-key',
		'basic-usage': '#try-it',
		'feedback-and-support': '/troubleshooting/#get-help',
	},
};

const config = defineConfig(
	createObsidianDocsConfig({
		name: 'Auralite',
		slug: 'auralite',
		icon: 'auralite',
		tagline: 'Voice transcription and an AI assistant for Obsidian, using your own OpenAI key.',
		repoUrl: 'https://github.com/chhoumann/auralite',
		siteUrl: 'https://auralite.obsidian.guide',
		editBaseUrl: 'https://github.com/chhoumann/auralite/edit/master/docs/',
		sidebar: [
			{ label: 'Start here', items: ['index', 'get-started'] },
			{
				label: 'Use Auralite',
				items: ['transcribe', 'assistant', 'write', 'create-notes', 'edit-notes', 'quickadd'],
			},
			{ label: 'Configure', items: ['settings', 'models-and-usage', 'privacy'] },
			{ label: 'Reference', items: ['commands', 'troubleshooting'] },
		],
		head: [
			{
				tag: 'style',
				content: readFileSync(new URL('./src/font-fallbacks.css', import.meta.url), 'utf8'),
			},
			{
				tag: 'script',
				content: `(() => {
	const moved = ${JSON.stringify(movedFragments)};
	const path = location.pathname.endsWith('/') ? location.pathname : location.pathname + '/';
	const target = moved[path] && moved[path][decodeURIComponent(location.hash.slice(1))];
	if (target) location.replace(target);
})();`,
			},
		],
	}),
);

// Inline the CSS, so a first visit paints from the HTML response. As a separate
// file it cost another round trip and shared bandwidth with the font preloads.
export default { ...config, build: { inlineStylesheets: 'always' } };
