export interface Passage {
	text: string;
	start: number;
	end: number;
	headings: string[];
}

export interface NoteHit {
	id: string;
	score: number;
	passage: Passage | null;
}
