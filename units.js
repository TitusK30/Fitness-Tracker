// The units you read and type in: lb or kg, yards or meters (picked in Settings).
// Everything is SAVED in pounds and yards, whatever you pick, so switching never changes a log.
// "Shown" numbers are the ones on screen; "stored" numbers are pounds and yards.
import { data } from "./store.js";

const POUNDS_PER_KILOGRAM = 2.20462262;
const YARDS_PER_METER = 1.0936133;

export const isMetricWeight = () => data.settings?.weightUnit === "kg";
export const isMetricSwim = () => data.settings?.swimUnit === "m";
export const getWeightUnit = () => (isMetricWeight() ? "kg" : "lb");
export const getSwimUnit = () => (isMetricSwim() ? "m" : "yd");
export const getSwimUnitName = () => (isMetricSwim() ? "Meters" : "Yards");

const roundTo = (value, step) => Math.round(value / step) * step;
const keepFourDecimals = (value) => Math.round(value * 10000) / 10000;

// 155 lb -> 70.25 kg (nearest quarter kilo). Pounds stay as they are.
export function toShownWeight(pounds) {
  return isMetricWeight() ? roundTo(pounds / POUNDS_PER_KILOGRAM, 0.25) : pounds;
}
export function toStoredWeight(shownWeight) {
  return isMetricWeight() ? keepFourDecimals(shownWeight * POUNDS_PER_KILOGRAM) : shownWeight;
}
export function formatWeight(pounds) {
  return `${toShownWeight(pounds)} ${getWeightUnit()}`;
}

export function toShownSwim(yards) {
  return isMetricSwim() ? Math.round(yards / YARDS_PER_METER) : yards;
}
export function toStoredSwim(shownDistance) {
  return isMetricSwim() ? keepFourDecimals(shownDistance * YARDS_PER_METER) : shownDistance;
}
export function formatSwim(yards) {
  return `${toShownSwim(yards).toLocaleString("en-US")} ${getSwimUnit()}`;
}

// Interval reps snap to real pool distances: 8 × 100 yd reads 8 × 100 m, not 8 × 91 m.
export function toShownSwimRep(yards) {
  return isMetricSwim() ? Math.max(roundTo(yards / YARDS_PER_METER, 50), 25) : yards;
}

// A swim pace saved as minutes per 100 yards, in minutes per 100 of the shown unit.
export function toShownSwimPace(minutesPer100Yards) {
  return isMetricSwim() ? minutesPer100Yards * YARDS_PER_METER : minutesPer100Yards;
}

// A number box that shows one unit and saves another. The saved number is remembered with the box,
// so opening and saving a workout without touching the box never nudges it by a rounding.
export function fillUnitInput(input, storedValue, toShown) {
  input.value = storedValue == null ? "" : toShown(storedValue);
  input.dataset.storedValue = storedValue ?? "";
  input.dataset.shownValue = input.value;
}
export function readUnitInput(input, toStored) {
  if (!input.value) return null;
  if (input.dataset.storedValue && input.value === input.dataset.shownValue) return Number(input.dataset.storedValue);
  return toStored(Number(input.value)) || null;
}
