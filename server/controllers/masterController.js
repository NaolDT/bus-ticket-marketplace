const City = require('../models/City');
const httpError = require('../utils/httpError');

async function listCities(req, res) {
  const cities = await City.find({ isActive: true }).sort({ 'name.en': 1 });
  res.json({ count: cities.length, cities });
}

async function createCity(req, res) {
  const { name, region, terminals } = req.body;

  if (!name || !name.en || !name.am || !region) {
    throw httpError(400, 'City name in English, Amharic, and region are required');
  }

  const existing = await City.findOne({ 'name.en': name.en.trim() });
  if (existing) {
    throw httpError(409, `City '${name.en}' already exists`);
  }

  const city = await City.create({
    name: { en: name.en.trim(), am: name.am.trim() },
    region: region.trim(),
    terminals: Array.isArray(terminals) ? terminals : [],
  });

  res.status(201).json({ city });
}

async function addTerminal(req, res) {
  const { cityId } = req.params;
  const { name, code, address } = req.body;

  if (!name || !name.en || !name.am) {
    throw httpError(400, 'Terminal name in English and Amharic is required');
  }

  const city = await City.findById(cityId);
  if (!city) {
    throw httpError(404, 'City not found');
  }

  city.terminals.push({
    name: { en: name.en.trim(), am: name.am.trim() },
    code: code ? code.trim().toUpperCase() : undefined,
    address: address ? address.trim() : undefined,
    isActive: true,
  });

  await city.save();
  res.status(201).json({ message: 'Terminal added', city });
}

module.exports = { listCities, createCity, addTerminal };
