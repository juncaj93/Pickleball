// Undo on admin toasts (Zip 13): an Undo button for 5 seconds on the toast after a money or game action on the organizer screens. The save
// waits those 5 seconds and is dropped if Undo is tapped, so an undone tap never reaches the database.

/** How long the Undo button stays on an organizer toast, and how long the save waits. */
export const ADMIN_UNDO_MS = 5000;
