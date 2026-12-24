export const CATEGORIES: Record<string, string[]> = {
  animals: ["cat","dog","elephant","lion","tiger","fish","horse","rabbit","snake","monkey"],
  food: ["apple","banana","mango","pizza","burger","cake","bread","egg","carrot","grapes"],
  vehicles: ["car","bus","train","bicycle","airplane","boat","rocket","truck"],
  objects: ["house","chair","table","bed","door","window","clock","phone","laptop","book","pen","key","umbrella","glasses","shoe","hat","guitar","camera","kite","ball","ladder","bridge"],
  nature: ["sun","moon","star","cloud","rain","tree","flower","mountain","river","fire"],
  actions: ["running","swimming","dancing","sleeping","cooking","reading","jumping","singing"],
};
export const ALL_WORDS = Object.values(CATEGORIES).flat();
