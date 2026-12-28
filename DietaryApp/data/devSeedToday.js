// TEMPORARY test data: logs 4 meals for today (~2,250 kcal = 75% of a 3,000 kcal goal), once per day (75% batch + a +35% batch for the over-goal test).
// Delete this file, devSeedToday.json and its call in App.js when no longer needed.
import AsyncStorage from '@react-native-async-storage/async-storage';
import meals from './devSeedToday.json';
import extra from './devSeedExtra.json';
import { localDayKey } from '../domain/meal';

const seed = async (repo, list, keyName) => {
  const now = new Date();
  const key = `${keyName}:${localDayKey(now.getTime())}`;
  if (await AsyncStorage.getItem(key)) return false;
  await AsyncStorage.setItem(key, '1'); // set first so a failure halfway never doubles the meals on the next launch
  for (const m of list) {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), Math.floor(m.hour), Math.round((m.hour % 1) * 60));
    await repo.createMeal({ loggedAt: at.getTime(), category: m.category, items: m.items, source: { kind: 'manual' } });
  }
  return true;
};

// 75% of a 3,000 kcal goal, then +2 snacks -> ~110% (each batch runs once per day).
export const seedTodayOnce = async (repo) => {
  await seed(repo, meals, 'devSeedToday');
  await seed(repo, extra, 'devSeedToday110');
};
