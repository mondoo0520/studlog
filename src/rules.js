// What the comparison treats as noise, and what it never may.

/** Rewritten by Studio on its own. A creator never edits these. */
export const IGNORED = new Set(['UniqueId', 'HistoryId', 'ScriptGuid', 'DistributedGameTime', 'SerializedOverrides', 'PhysicsGrid']);

/** The editor's own camera follows whoever saved the file. */
export const EDITOR_CAMERA = new Set(['CFrame', 'Focus', 'FieldOfView']);

/**
 * A property that exists in only one of the files usually means the two were
 * saved by different Studio versions, so it is listed once instead of on every
 * object. These are the exceptions: here a missing value means empty or off,
 * and a change matters too much to fold away.
 */
export const NEVER_SKIP = new Set(['Source', 'LinkedSource', 'Tags', 'AttributesSerialize', 'Disabled', 'RunContext', 'HttpEnabled', 'LoadStringEnabled', 'AllowThirdPartySales']);
