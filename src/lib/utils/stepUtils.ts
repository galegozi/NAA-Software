/**
 * Step utilities for the unified analyze wizard.
 *
 * The wizard is a single fixed flow for every environment:
 *   0 Welcome -> 1 Analysis Details -> 2 Select Isotopes -> 3 Build Library
 *     -> 4 Unknown Materials -> 5 Review
 *
 * Welcome and Analysis Details are setup pages and are not numbered: the user-
 * facing "Step N" labels start at Select Isotopes (Step 1) and end at Review
 * (Step 4), so the internal index is the display number + 1 from there on.
 */

export const APP_VERSION = '7.2 DEVELOPER PREVIEW';

/**
 * Step type enumeration
 */
export enum StepType {
	WELCOME = 'WELCOME',
	ANALYSIS_DETAILS = 'ANALYSIS_DETAILS',
	SELECT_ISOTOPES = 'SELECT_ISOTOPES',
	BUILD_LIBRARY = 'BUILD_LIBRARY',
	UNKNOWN_MATERIALS = 'UNKNOWN_MATERIALS',
	REVIEW = 'REVIEW'
}

/**
 * Fixed step numbers (0-indexed; step 0 is the welcome screen).
 */
export const STEP = {
	WELCOME: 0,
	ANALYSIS_DETAILS: 1,
	SELECT_ISOTOPES: 2,
	BUILD_LIBRARY: 3,
	UNKNOWN_MATERIALS: 4,
	REVIEW: 5
} as const;

/** Internal index of the first numbered step ("Step 1"). */
const FIRST_NUMBERED_STEP = STEP.SELECT_ISOTOPES;

/** Last step of the wizard. */
export const REVIEW_STEP = STEP.REVIEW;

/** Denominator for progress ("Step X of TOTAL_STEPS") — numbered steps only. */
export const TOTAL_STEPS = STEP.REVIEW - FIRST_NUMBERED_STEP + 1;

const STEP_ORDER: StepType[] = [
	StepType.WELCOME,
	StepType.ANALYSIS_DETAILS,
	StepType.SELECT_ISOTOPES,
	StepType.BUILD_LIBRARY,
	StepType.UNKNOWN_MATERIALS,
	StepType.REVIEW
];

const STEP_SHORT_LABEL: Record<StepType, string> = {
	[StepType.WELCOME]: 'Welcome',
	[StepType.ANALYSIS_DETAILS]: 'Analysis Details',
	[StepType.SELECT_ISOTOPES]: 'Select Isotopes',
	[StepType.BUILD_LIBRARY]: 'Build Library',
	[StepType.UNKNOWN_MATERIALS]: 'Unknown Materials',
	[StepType.REVIEW]: 'Review'
};

function clamp(value: number, low: number, high: number): number {
	return Math.min(Math.max(value, low), high);
}

/**
 * Get the current step type
 */
export function getStepType(step: number): StepType {
	return STEP_ORDER[clamp(Math.trunc(step), 0, REVIEW_STEP)] ?? StepType.REVIEW;
}

/**
 * Get step title for display
 */
export function getStepTitle(step: number): string {
	const type = getStepType(step);
	const number = getDisplayStepNumber(step);
	return number === null ? STEP_SHORT_LABEL[type] : `Step ${number}: ${STEP_SHORT_LABEL[type]}`;
}

/**
 * User-facing step number ("Step N"), or `null` for the unnumbered setup pages
 * (Welcome, Analysis Details).
 */
export function getDisplayStepNumber(step: number): number | null {
	const clampedStep = clamp(Math.trunc(step), 0, REVIEW_STEP);
	return clampedStep < FIRST_NUMBERED_STEP ? null : clampedStep - FIRST_NUMBERED_STEP + 1;
}

/**
 * Determine the back button text based on current step
 */
export function getBackButtonText(step: number): string {
	if (step <= STEP.WELCOME) {
		return 'Back';
	}
	return `Back: ${STEP_SHORT_LABEL[getStepType(step - 1)]}`;
}

/**
 * Determine the next button text based on current step
 */
export function getNextButtonText(step: number): string {
	if (step >= REVIEW_STEP) {
		return 'Review All Information';
	}
	return `Next: ${STEP_SHORT_LABEL[getStepType(step + 1)]}`;
}

/**
 * Calculate progress percentage
 */
export function getProgressPercentage(step: number): number {
	const number = getDisplayStepNumber(step) ?? 0;
	return Math.round((number / TOTAL_STEPS) * 100);
}

/**
 * The final review step number.
 */
export function getReviewStep(): number {
	return REVIEW_STEP;
}
