import "../src/lib/load-env";
import { createBrandStore } from "../src/brand-store";
import { fixtureBrands, seedFixtureBrand } from "../src/lib/seed";

const requested = process.argv.slice(2);
const brands = requested.length ? requested : await fixtureBrands();
const store = createBrandStore();
try {
  for (const brand of brands) {
    const { written, assets } = await seedFixtureBrand(store, brand);
    console.log(`${brand}: ${written.length} File Versions written, ${assets.length} Assets`);
  }
} finally {
  await store.close();
}
