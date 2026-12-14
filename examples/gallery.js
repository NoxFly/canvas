// Gallery shell: a menu of every example (manifest.js), the selected one in an iframe.
// The selection lives in the URL hash (#slug), so a link opens a given example.
import { categories, examples } from './manifest.js';

const SOURCE_URL = 'https://github.com/NoxFly/canvas/blob/v2/examples';

const menu = document.getElementById('menu');
const filter = document.getElementById('filter');
const viewer = document.getElementById('viewer');
const title = document.getElementById('title');
const description = document.getElementById('description');
const source = document.getElementById('source');

/** slug → menu link */
const links = new Map();

for (const category of categories) {
	const heading = document.createElement('h3');
	heading.textContent = category.title;
	heading.dataset.category = category.id;
	menu.append(heading);

	for (const example of examples.filter((e) => e.category === category.id)) {
		const link = document.createElement('a');
		link.href = `#${example.slug}`;
		link.textContent = example.title;
		link.title = example.description;
		link.dataset.category = category.id;
		menu.append(link);
		links.set(example.slug, link);
	}
}

const show = () => {
	const slug = location.hash.slice(1);
	const example = examples.find((e) => e.slug === slug) ?? examples[0];

	for (const [s, link] of links) link.classList.toggle('selected', s === example.slug);

	const path = `${example.category}/${example.slug}`;
	viewer.src = `./${path}/`;
	title.textContent = example.title;
	description.textContent = example.description;
	source.href = `${SOURCE_URL}/${path}/sketch.js`;
	document.title = `${example.title} — @noxfly/canvas`;
};

// keyboard examples need the focus inside the iframe
viewer.addEventListener('load', () => viewer.contentWindow?.focus());

filter.addEventListener('input', () => {
	const words = filter.value.toLowerCase().split(/\s+/).filter(Boolean);

	for (const example of examples) {
		const text = `${example.title} ${example.description}`.toLowerCase();
		links.get(example.slug).classList.toggle('hidden', !words.every((w) => text.includes(w)));
	}

	for (const heading of menu.querySelectorAll('h3')) {
		const visible = menu.querySelector(`a[data-category="${heading.dataset.category}"]:not(.hidden)`);
		heading.classList.toggle('hidden', !visible);
	}
});

window.addEventListener('hashchange', show);
show();
