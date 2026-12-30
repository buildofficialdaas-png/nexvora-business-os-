/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Nexvora — Industry-Aware Procurement Presets & Units Registry
 * Provides dynamic defaults, item suggestions, and unit of measures (m, cm, kg, tonnes, litre, reams, etc.)
 * tailored specifically for each business vertical (Tech, Fashion, Manufacturing, Retail, Healthcare, Construction, etc.)
 */

export interface UnitOption {
  value: string;
  label: string;
}

export interface IndustryProcurementPreset {
  modalTitle: string;
  modalSubtitle: string;
  defaultItemName: string;
  defaultQty: string;
  defaultUnit: string;
  defaultBenchmarkRate: string;
  defaultCashPaid: string;
  defaultVendor: string;
  itemSuggestions: string[];
  unitOptions: UnitOption[];
  verifierLabel: string;
  quantityCheckNotice: string;
}

export function getIndustryProcurementPreset(businessType?: string): IndustryProcurementPreset {
  const type = (businessType || 'restaurant').toLowerCase().trim();

  switch (type) {
    case 'technology':
      return {
        modalTitle: 'Quick Cash / Local Hardware Procurement',
        modalSubtitle: 'Direct unbilled cash purchase for IT components, microcontrollers, cables, or server parts.',
        defaultItemName: 'Microcontroller / PCB Board',
        defaultQty: '10',
        defaultUnit: 'pcs',
        defaultBenchmarkRate: '450',
        defaultCashPaid: '4500',
        defaultVendor: 'Local Electronics Market / Nehru Place Distributor',
        itemSuggestions: [
          'Microcontroller / PCB Board',
          'Cat6 Patch Cables (10m)',
          'Power Adapters (12V/2A)',
          'DDR4 RAM Modules (8GB)',
          'Solid State Drives (256GB SSD)',
          'Solder Wire & Consumables',
        ],
        unitOptions: [
          { value: 'pcs', label: 'pcs (Pieces)' },
          { value: 'units', label: 'units (Units)' },
          { value: 'boxes', label: 'boxes (Boxes / Packs)' },
          { value: 'lots', label: 'lots (Lots)' },
          { value: 'sets', label: 'sets (Sets / Kits)' },
          { value: 'coils', label: 'coils / rolls' },
          { value: 'm', label: 'm (Meters)' },
        ],
        verifierLabel: 'Lab In-Charge / Hardware Engineer',
        quantityCheckNotice: 'Batch count & serials verified by Hardware Engineer (prevents component shortage or miscount).',
      };

    case 'fashion':
      return {
        modalTitle: 'Quick Cash / Local Fabric & Trim Sourcing',
        modalSubtitle: 'Unbilled local cash purchase for fabrics, dye lots, buttons, threads, or atelier packaging.',
        defaultItemName: 'Cotton Fabric Roll (Suiting/Shirtings)',
        defaultQty: '20',
        defaultUnit: 'm',
        defaultBenchmarkRate: '120',
        defaultCashPaid: '2400',
        defaultVendor: 'Wholesale Textile Market / Fabric Merchant',
        itemSuggestions: [
          'Cotton Fabric (Meters)',
          'Sewing Thread Spools (Pack)',
          'Metal Zippers / Metallic Buttons',
          'Interlining / Canvas Rolls',
          'Garment Hangers & Dust Covers',
          'Satin Ribbon Rolls',
        ],
        unitOptions: [
          { value: 'm', label: 'm (Meters)' },
          { value: 'cm', label: 'cm (Centimeters)' },
          { value: 'yards', label: 'yards (Yards)' },
          { value: 'pcs', label: 'pcs (Pieces / Buttons)' },
          { value: 'spools', label: 'spools / rolls' },
          { value: 'boxes', label: 'boxes' },
          { value: 'kg', label: 'kg (Kilograms)' },
        ],
        verifierLabel: 'Master Tailor / Atelier Manager',
        quantityCheckNotice: 'Measurement & meter scale verified by Master Tailor (prevents purchaser claiming 20m when only 15m received).',
      };

    case 'manufacturing':
      return {
        modalTitle: 'Quick Cash / Local Metal & Raw Material Sourcing',
        modalSubtitle: 'Direct cash purchase for raw metals, fasteners, cutting fluids, or shop floor hardware.',
        defaultItemName: 'MS Steel Rods / Flat Bars',
        defaultQty: '50',
        defaultUnit: 'kg',
        defaultBenchmarkRate: '65',
        defaultCashPaid: '3250',
        defaultVendor: 'Local Steel & Metal Trader / Hardware Mandi',
        itemSuggestions: [
          'MS Steel Rods / Flat Bars',
          'Industrial Hex Bolts & Nuts',
          'CNC Cutting Fluid / Lubricant',
          'Grinding Discs / Wheels',
          'Welding Electrodes (Packs)',
          'CRCA Sheet Metal (Sheets)',
        ],
        unitOptions: [
          { value: 'kg', label: 'kg (Kilograms)' },
          { value: 'tonnes', label: 'tonnes (Metric Tons)' },
          { value: 'm', label: 'm (Meters)' },
          { value: 'pcs', label: 'pcs (Pieces)' },
          { value: 'sheets', label: 'sheets (Sheets)' },
          { value: 'litre', label: 'litre (L)' },
          { value: 'boxes', label: 'boxes' },
        ],
        verifierLabel: 'Shop Floor Supervisor / Storekeeper',
        quantityCheckNotice: 'Weighbridge / scale receipt verified by Storekeeper (prevents purchaser claiming 50kg when only 35kg delivered).',
      };

    case 'retail':
      return {
        modalTitle: 'Quick Cash / Local Retail Store Replenishment',
        modalSubtitle: 'Unbilled local purchase for store packaging, barcode rolls, or quick stock items.',
        defaultItemName: 'Barcode Thermal Paper Rolls',
        defaultQty: '10',
        defaultUnit: 'packs',
        defaultBenchmarkRate: '80',
        defaultCashPaid: '800',
        defaultVendor: 'Wholesale Stationery & Packaging Merchant',
        itemSuggestions: [
          'Barcode Thermal Paper Rolls',
          'Cardboard Shipping Boxes',
          'Poly Carry Bags (Bulk)',
          'Adhesive Packing Tape',
          'Price Tag Labels / Stickers',
        ],
        unitOptions: [
          { value: 'packs', label: 'packs (Packs / Bundles)' },
          { value: 'pcs', label: 'pcs (Pieces)' },
          { value: 'boxes', label: 'boxes (Cartons)' },
          { value: 'rolls', label: 'rolls (Rolls)' },
          { value: 'kg', label: 'kg (Kilograms)' },
          { value: 'dozens', label: 'dozens' },
        ],
        verifierLabel: 'Store Manager / Cash Counter Lead',
        quantityCheckNotice: 'Box count & pack quantity confirmed by Store Manager.',
      };

    case 'professional_services':
      return {
        modalTitle: 'Quick Cash / Local Practice Expense & Subcontractor',
        modalSubtitle: 'Direct cash disbursement for freelance assistance, research dossiers, or client filing.',
        defaultItemName: 'Subcontractor / Research Analyst Day',
        defaultQty: '2',
        defaultUnit: 'days',
        defaultBenchmarkRate: '1500',
        defaultCashPaid: '3000',
        defaultVendor: 'Independent Consultant / Subcontractor',
        itemSuggestions: [
          'Subcontractor Consulting Days',
          'Research Dossier License',
          'Audit Docket Binding Folders',
          'Executive A4 Bond Paper',
          'Stamp Paper / Conveyance',
        ],
        unitOptions: [
          { value: 'days', label: 'days (Consulting Days)' },
          { value: 'hours', label: 'hours (Billable Hours)' },
          { value: 'licenses', label: 'licenses' },
          { value: 'units', label: 'units' },
          { value: 'packs', label: 'packs' },
          { value: 'pcs', label: 'pcs' },
        ],
        verifierLabel: 'Managing Partner / Practice Lead',
        quantityCheckNotice: 'Timesheet / deliverable sign-off verified by Practice Lead.',
      };

    case 'healthcare_pharma':
      return {
        modalTitle: 'Quick Cash / Local Pharma & Medical Supplies',
        modalSubtitle: 'Direct cash purchase for clinical disposables, surgical gloves, cotton, or emergency stocks.',
        defaultItemName: 'Disposable Nitrile Gloves (Box)',
        defaultQty: '5',
        defaultUnit: 'boxes',
        defaultBenchmarkRate: '250',
        defaultCashPaid: '1250',
        defaultVendor: 'Wholesale Medical & Surgical Agency',
        itemSuggestions: [
          'Disposable Gloves (Boxes)',
          'Sterile Syringes & Needles',
          'Medical Absorbent Cotton Rolls',
          'Diagnostic Test Reagents / Strips',
          'Antiseptic Lotion / Alcohol Wipes',
          'Face Masks & Protective Aprons',
        ],
        unitOptions: [
          { value: 'boxes', label: 'boxes (Boxes)' },
          { value: 'strips', label: 'strips (Strips)' },
          { value: 'vials', label: 'vials / ampoules' },
          { value: 'pcs', label: 'pcs (Pieces)' },
          { value: 'ml', label: 'ml (Millilitres)' },
          { value: 'packs', label: 'packs' },
          { value: 'kg', label: 'kg' },
        ],
        verifierLabel: 'Chief Pharmacist / Clinic Administrator',
        quantityCheckNotice: 'Batch number & expiration verified by Pharmacist on arrival.',
      };

    case 'realestate_construction':
      return {
        modalTitle: 'Quick Cash / Local Site Material Procurement',
        modalSubtitle: 'Direct unbilled cash purchase for site cement, sand, bricks, TMT steel, or hardware.',
        defaultItemName: 'PPC Cement Bags',
        defaultQty: '20',
        defaultUnit: 'bags',
        defaultBenchmarkRate: '380',
        defaultCashPaid: '7600',
        defaultVendor: 'Local Construction Material Mandi',
        itemSuggestions: [
          'PPC Cement Bags',
          'TMT Steel Bars (8mm/12mm)',
          'Coarse River Sand / Aggregate',
          'Red Clay Bricks',
          'Waterproofing Compound Cans',
          'Plywood / Shuttering Boards',
        ],
        unitOptions: [
          { value: 'bags', label: 'bags (Bags)' },
          { value: 'tonnes', label: 'tonnes (Metric Tons)' },
          { value: 'sq ft', label: 'sq ft (Square Feet)' },
          { value: 'pcs', label: 'pcs (Pieces / Bricks)' },
          { value: 'brass', label: 'brass (Truckloads / Brass)' },
          { value: 'm', label: 'm (Meters)' },
        ],
        verifierLabel: 'Site Engineer / Material In-Charge',
        quantityCheckNotice: 'Gate pass & physical count verified by Site Engineer.',
      };

    case 'education_coaching':
      return {
        modalTitle: 'Quick Cash / Local Academy Stationery & Materials',
        modalSubtitle: 'Unbilled local purchase for printing paper, whiteboard markers, or test booklets.',
        defaultItemName: 'A4 Printing Paper (Paper Reams)',
        defaultQty: '10',
        defaultUnit: 'reams',
        defaultBenchmarkRate: '240',
        defaultCashPaid: '2400',
        defaultVendor: 'Wholesale Stationery Merchant / Publisher',
        itemSuggestions: [
          'A4 Printing Paper Reams',
          'Whiteboard Marker Pens & Inks',
          'Printed Mock Test Booklet Packs',
          'Student Lanyards & ID Holders',
          'Exam Clipboards & Answer Sheets',
        ],
        unitOptions: [
          { value: 'reams', label: 'reams (Paper Reams)' },
          { value: 'packs', label: 'packs' },
          { value: 'boxes', label: 'boxes' },
          { value: 'pcs', label: 'pcs (Pieces)' },
          { value: 'sets', label: 'sets' },
        ],
        verifierLabel: 'Academy Administrator / Center In-Charge',
        quantityCheckNotice: 'Ream & pack count verified by Academy Administrator.',
      };

    case 'logistics_transport':
      return {
        modalTitle: 'Quick Cash / Highway Fuel & Fleet Spares',
        modalSubtitle: 'Direct cash payment for diesel fuel, tyres, engine oil, or emergency trip repairs.',
        defaultItemName: 'Diesel Fuel (Litres)',
        defaultQty: '50',
        defaultUnit: 'litre',
        defaultBenchmarkRate: '92',
        defaultCashPaid: '4600',
        defaultVendor: 'Highway Fuel Station / Auto Parts Dealer',
        itemSuggestions: [
          'Diesel Fuel (Litres)',
          'Commercial Truck Tyres',
          'Heavy-Duty Engine Oil (Cans)',
          'Hydraulic Fluid Cans',
          'Cargo Belts & Fastening Straps',
          'Spare Bulbs & Fuse Kits',
        ],
        unitOptions: [
          { value: 'litre', label: 'litre (L)' },
          { value: 'pcs', label: 'pcs (Pieces / Tyres)' },
          { value: 'km', label: 'km (Service Distance)' },
          { value: 'pairs', label: 'pairs' },
          { value: 'barrels', label: 'barrels / cans' },
        ],
        verifierLabel: 'Fleet Manager / Depot Superintendent',
        quantityCheckNotice: 'Fuel pump slip & meter reading verified by Fleet Manager.',
      };

    case 'restaurant':
    default:
      return {
        modalTitle: 'Quick Cash / Mandi Procurement',
        modalSubtitle: 'Direct unbilled cash purchase for raw kitchen supplies, vegetables, dairy, or oils.',
        defaultItemName: 'Fresh Tomato (Tamatar)',
        defaultQty: '5',
        defaultUnit: 'kg',
        defaultBenchmarkRate: '35',
        defaultCashPaid: '175',
        defaultVendor: 'Local Sabzi Mandi / Dairy Vendor',
        itemSuggestions: [
          'Fresh Tomato (Tamatar)',
          'Fresh Milk / Cottage Cheese (Paneer)',
          'Basmati Rice (Chawal)',
          'Refined Cooking Oil (Cans)',
          'Onions (Pyaaz)',
          'Takeaway Packaging Containers',
        ],
        unitOptions: [
          { value: 'kg', label: 'kg (Kilograms)' },
          { value: 'g', label: 'g (Grams)' },
          { value: 'litre', label: 'litre (L)' },
          { value: 'ml', label: 'ml' },
          { value: 'pcs', label: 'pcs (Pieces)' },
          { value: 'crates', label: 'crates / boxes' },
        ],
        verifierLabel: 'Receiving Chef / Kitchen Storekeeper',
        quantityCheckNotice: 'Digital weigh scale reading confirmed by Receiving Chef (prevents purchaser claiming 5kg when only 3kg arrived).',
      };
  }
}
