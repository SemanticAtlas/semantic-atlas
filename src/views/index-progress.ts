import type { Translate } from '../i18n';
import type { IndexState } from '../indexing/service';

export function formatIndexRate(rate: number | null, t: Translate): string {
	if (rate === null || !Number.isFinite(rate) || rate <= 0) return '';
	const [value, key] = rate >= 1 ? [rate, 'index.rate.second'] as const
		: rate >= 1 / 60 ? [rate * 60, 'index.rate.minute'] as const
			: [rate * 3600, 'index.rate.hour'] as const;
	return t(key, { value: value.toLocaleString(undefined, { maximumSignificantDigits: 2 }) });
}

export class IndexProgress {
	private readonly spinner: HTMLElement;
	private readonly text: HTMLElement;
	private readonly progress: HTMLProgressElement;

	constructor(private readonly root: HTMLElement, private readonly t: Translate) {
		root.classList.add('semantic-atlas-index-progress');
		root.setAttribute('role', 'status');
		this.spinner = root.ownerDocument.createElement('span');
		this.spinner.className = 'semantic-atlas-index-spinner';
		this.spinner.setAttribute('aria-hidden', 'true');
		this.text = root.ownerDocument.createElement('span');
		this.progress = root.ownerDocument.createElement('progress');
		root.append(this.spinner, this.text, this.progress);
		root.hidden = true;
	}

	update(state: IndexState): void {
		const { phase, done, total, bytesDone, bytesTotal, message, ratePerSecond, batch } = state;
		const active = phase === 'loading' || phase === 'scanning' || phase === 'downloading' || phase === 'indexing';
		this.root.hidden = !active && phase !== 'paused' && phase !== 'error';
		this.spinner.hidden = !active;
		const label = phase === 'indexing' ? this.t('index.statusIndexing', { done, total })
			: phase === 'scanning' ? this.t('index.statusScanning')
				: phase === 'downloading' ? (bytesTotal > 0 ? this.t('index.statusDownloading', { percent: Math.min(100, Math.floor(100 * bytesDone / bytesTotal)) }) : this.t('index.statusDownloadingUnknown'))
					: phase === 'loading' ? this.t('index.statusLoading')
						: phase === 'paused' ? this.t('index.statusPaused', { done, total })
							: phase === 'error' ? this.t('index.error', { message }) : '';
		const rate = phase === 'indexing' || phase === 'paused' ? formatIndexRate(ratePerSecond, this.t) : '';
		const average = rate ? this.t('index.rate.average', { rate }) : '';
		const pending = (phase === 'indexing' || phase === 'paused') && batch && batch.total > 0
			? this.t('index.batch', { processed: batch.processed, total: batch.total }) : '';
		const description = [label, average, pending].filter(Boolean).join(' — ');
		this.text.textContent = description;
		this.root.title = description;
		const maximum = phase === 'downloading' ? bytesTotal : phase === 'indexing' || phase === 'paused' ? total : 0;
		this.progress.hidden = maximum <= 0;
		if (maximum > 0) {
			this.progress.max = maximum;
			this.progress.value = Math.max(0, Math.min(maximum, phase === 'downloading' ? bytesDone : done));
			this.progress.setAttribute('aria-label', description);
		} else {
			this.progress.removeAttribute('value');
			this.progress.removeAttribute('aria-label');
		}
	}
}
