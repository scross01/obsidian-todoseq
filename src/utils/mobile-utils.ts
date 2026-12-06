/**
 * Mobile device detection utilities.
 */

import { Platform } from 'obsidian';

/**
 * Detect if the current device is a phone (not a tablet).
 *
 * Obsidian knows the mode: `Platform.isPhone` is true in a mobile app with
 * very limited screen space, and false on tablets and desktop. Use it instead
 * of comparing the viewport width — a landscape phone is wider than a small
 * tablet, and Obsidian 1.16 can switch between phone and tablet layouts
 * without a restart.
 *
 * @returns true if the device is a phone, false otherwise
 */
export function isPhoneDevice(): boolean {
  return Platform.isPhone;
}
