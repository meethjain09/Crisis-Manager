import type { Scenario, Slot, Volunteer } from '../../src/engine/types';

const DAY_TIMES: readonly [string, string][] = [
  ['09:00', '10:30'],
  ['10:30', '12:00'],
  ['12:00', '13:30'],
  ['14:00', '15:30'],
  ['15:30', '17:00'],
  ['17:00', '18:30'],
];

const SLOTS: Slot[] = [1, 2].flatMap((day) =>
  DAY_TIMES.map(([start, end], sIdx) => ({
    id: `D${day}S${sIdx + 1}`,
    index: (day - 1) * 6 + sIdx,
    day,
    start,
    end,
    label: `Day ${day} · Slot ${sIdx + 1}`,
  })),
);

const ALL_SLOT_IDS = SLOTS.map((s) => s.id);
const DAY1_SLOTS = ALL_SLOT_IDS.slice(0, 6);
const DAY2_SLOTS = ALL_SLOT_IDS.slice(6, 12);
const MORNING_SLOTS = ['D1S1', 'D1S2', 'D1S3', 'D2S1', 'D2S2', 'D2S3'];
const AFTERNOON_SLOTS = ['D1S4', 'D1S5', 'D1S6', 'D2S4', 'D2S5', 'D2S6'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function buildVolunteers(): Volunteer[] {
  const vols: Volunteer[] = [];
  for (let i = 1; i <= 50; i++) {
    const id = `VOL${pad2(i)}`;
    if (i <= 15) {
      vols.push({ id, name: `Volunteer ${pad2(i)} (All-Access)`, availableSlotIds: [...ALL_SLOT_IDS], maxSlots: 8 });
    } else if (i <= 25) {
      vols.push({ id, name: `Volunteer ${pad2(i)} (Day 1)`, availableSlotIds: [...DAY1_SLOTS], maxSlots: 5 });
    } else if (i <= 35) {
      vols.push({ id, name: `Volunteer ${pad2(i)} (Day 2)`, availableSlotIds: [...DAY2_SLOTS], maxSlots: 5 });
    } else if (i <= 43) {
      vols.push({ id, name: `Volunteer ${pad2(i)} (Morning)`, availableSlotIds: [...MORNING_SLOTS], maxSlots: 4 });
    } else {
      vols.push({ id, name: `Volunteer ${pad2(i)} (Afternoon)`, availableSlotIds: [...AFTERNOON_SLOTS], maxSlots: 4 });
    }
  }
  return vols;
}

export const defaultScenarioData: Scenario = {
  name: 'Techfest 2026 — Crisis Manager Default',
  currency: 'INR',
  totalAttendees: 5000,
  budget: 500000,
  slots: SLOTS,
  venues: [
    { id: 'V01', name: 'Main Auditorium', capacity: 1500, costPerSlot: 14000, closedSlotIds: [] },
    { id: 'V02', name: 'Open Air Theatre', capacity: 900, costPerSlot: 10000, closedSlotIds: [] },
    { id: 'V03', name: 'Convention Hall', capacity: 500, costPerSlot: 7500, closedSlotIds: [] },
    { id: 'V04', name: 'Seminar Hall A', capacity: 300, costPerSlot: 5000, closedSlotIds: [] },
    { id: 'V05', name: 'Seminar Hall B', capacity: 250, costPerSlot: 4500, closedSlotIds: [] },
    { id: 'V06', name: 'Lecture Hall 220', capacity: 220, costPerSlot: 4000, closedSlotIds: [] },
    { id: 'V07', name: 'Innovation Studio', capacity: 180, costPerSlot: 3500, closedSlotIds: [] },
    { id: 'V08', name: 'CS Lab Complex', capacity: 150, costPerSlot: 3000, closedSlotIds: [] },
    { id: 'V09', name: 'Room 120', capacity: 120, costPerSlot: 2500, closedSlotIds: [] },
    { id: 'V10', name: 'Robotics Lab', capacity: 80, costPerSlot: 2000, closedSlotIds: [] },
  ],
  events: [
    { id: 'E01', name: 'Inaugural AI Keynote', category: 'keynote', priority: 10, expectedAttendance: 1200, durationSlots: 1, minVolunteers: 6, baseCost: 18000, speakerId: 'SPK01', scheduledSlotId: 'D1S1', scheduledVenueId: 'V01' },
    { id: 'E02', name: 'Algorithmic Sprint Round 1', category: 'competition', priority: 6, expectedAttendance: 120, durationSlots: 1, minVolunteers: 3, baseCost: 5000, scheduledSlotId: 'D1S1', scheduledVenueId: 'V08' },
    { id: 'E03', name: 'Cloud Systems Architecture', category: 'talk', priority: 8, expectedAttendance: 420, durationSlots: 1, minVolunteers: 4, baseCost: 9000, speakerId: 'SPK02', scheduledSlotId: 'D1S2', scheduledVenueId: 'V03' },
    { id: 'E04', name: 'Full-Stack Robotics Bootcamp', category: 'workshop', priority: 7, expectedAttendance: 190, durationSlots: 2, minVolunteers: 3, baseCost: 8000, scheduledSlotId: 'D1S2', scheduledVenueId: 'V06' },
    { id: 'E05', name: 'Micro-Drone Time Trial', category: 'competition', priority: 5, expectedAttendance: 70, durationSlots: 1, minVolunteers: 2, baseCost: 4000, scheduledSlotId: 'D1S2', scheduledVenueId: 'V10' },
    { id: 'E06', name: 'Zero-Trust Security Talk', category: 'talk', priority: 7, expectedAttendance: 260, durationSlots: 1, minVolunteers: 3, baseCost: 7000, speakerId: 'SPK03', scheduledSlotId: 'D1S3', scheduledVenueId: 'V04' },
    { id: 'E07', name: 'Product Design Critique', category: 'workshop', priority: 5, expectedAttendance: 150, durationSlots: 1, minVolunteers: 3, baseCost: 5500, scheduledSlotId: 'D1S3', scheduledVenueId: 'V07' },
    { id: 'E08', name: 'Capture The Flag Qualifiers', category: 'competition', priority: 6, expectedAttendance: 210, durationSlots: 1, minVolunteers: 3, baseCost: 6500, scheduledSlotId: 'D1S4', scheduledVenueId: 'V05' },
    { id: 'E09', name: 'Open-Source Maintainers Panel', category: 'talk', priority: 4, expectedAttendance: 100, durationSlots: 1, minVolunteers: 2, baseCost: 4000, speakerId: 'SPK04', scheduledSlotId: 'D1S4', scheduledVenueId: 'V09' },
    { id: 'E10', name: 'Quantum Hardware Frontiers', category: 'talk', priority: 7, expectedAttendance: 240, durationSlots: 1, minVolunteers: 3, baseCost: 9000, speakerId: 'SPK05', scheduledSlotId: 'D1S5', scheduledVenueId: 'V04' },
    { id: 'E11', name: 'Edge ML Deployment Lab', category: 'workshop', priority: 6, expectedAttendance: 180, durationSlots: 1, minVolunteers: 3, baseCost: 6000, scheduledSlotId: 'D1S5', scheduledVenueId: 'V06' },
    { id: 'E12', name: 'UI Engineering Challenge', category: 'competition', priority: 4, expectedAttendance: 130, durationSlots: 1, minVolunteers: 2, baseCost: 4500, scheduledSlotId: 'D1S5', scheduledVenueId: 'V08' },
    { id: 'E13', name: 'Fusion Band Night', category: 'cultural', priority: 9, expectedAttendance: 800, durationSlots: 1, minVolunteers: 6, baseCost: 16000, scheduledSlotId: 'D1S6', scheduledVenueId: 'V02' },
    { id: 'E14', name: 'Creator Networking Mixer', category: 'other', priority: 3, expectedAttendance: 90, durationSlots: 1, minVolunteers: 2, baseCost: 3500, scheduledSlotId: 'D1S6', scheduledVenueId: 'V09' },
    { id: 'E15', name: 'Day 2 Future of Compute Keynote', category: 'keynote', priority: 9, expectedAttendance: 450, durationSlots: 1, minVolunteers: 4, baseCost: 10000, speakerId: 'SPK06', scheduledSlotId: 'D2S1', scheduledVenueId: 'V03' },
    { id: 'E16', name: 'Distributed Databases Clinic', category: 'workshop', priority: 8, expectedAttendance: 210, durationSlots: 1, minVolunteers: 3, baseCost: 7000, scheduledSlotId: 'D2S1', scheduledVenueId: 'V04' },
    { id: 'E17', name: 'Embedded Firmware Golf', category: 'competition', priority: 4, expectedAttendance: 65, durationSlots: 1, minVolunteers: 2, baseCost: 3500, scheduledSlotId: 'D2S1', scheduledVenueId: 'V10' },
    { id: 'E18', name: 'Autonomous Mobility Fireside', category: 'talk', priority: 7, expectedAttendance: 230, durationSlots: 1, minVolunteers: 3, baseCost: 8000, speakerId: 'SPK07', scheduledSlotId: 'D2S2', scheduledVenueId: 'V05' },
    { id: 'E19', name: 'Shader Art & WebGPU Lab', category: 'workshop', priority: 6, expectedAttendance: 140, durationSlots: 1, minVolunteers: 3, baseCost: 6000, scheduledSlotId: 'D2S2', scheduledVenueId: 'V07' },
    { id: 'E20', name: 'Sponsor Lounge Showcase', category: 'other', priority: 2, expectedAttendance: 95, durationSlots: 1, minVolunteers: 2, baseCost: 14000, scheduledSlotId: 'D2S2', scheduledVenueId: 'V09' },
    { id: 'E21', name: 'Generative AI Hands-on Workshop', category: 'workshop', priority: 9, expectedAttendance: 200, durationSlots: 1, minVolunteers: 4, baseCost: 9000, scheduledSlotId: 'D2S3', scheduledVenueId: 'V04' },
    { id: 'E22', name: 'National collegiate Hackathon Semis', category: 'competition', priority: 8, expectedAttendance: 460, durationSlots: 1, minVolunteers: 4, baseCost: 11000, scheduledSlotId: 'D2S3', scheduledVenueId: 'V03' },
    { id: 'E23', name: 'Bioinformatics & AI Talk', category: 'talk', priority: 6, expectedAttendance: 240, durationSlots: 1, minVolunteers: 3, baseCost: 7500, speakerId: 'SPK08', scheduledSlotId: 'D2S3', scheduledVenueId: 'V05' },
    { id: 'E24', name: '24h Hackathon Finale Pitch', category: 'competition', priority: 8, expectedAttendance: 240, durationSlots: 2, minVolunteers: 4, baseCost: 12000, scheduledSlotId: 'D2S4', scheduledVenueId: 'V04' },
    { id: 'E25', name: 'Compiler Construction Workshop', category: 'workshop', priority: 5, expectedAttendance: 160, durationSlots: 1, minVolunteers: 3, baseCost: 5500, scheduledSlotId: 'D2S4', scheduledVenueId: 'V07' },
    { id: 'E26', name: 'Indie Acoustic Showcase', category: 'cultural', priority: 2, expectedAttendance: 110, durationSlots: 1, minVolunteers: 2, baseCost: 15000, scheduledSlotId: 'D2S4', scheduledVenueId: 'V08' },
    { id: 'E27', name: 'Venture & DeepTech Panel', category: 'talk', priority: 6, expectedAttendance: 195, durationSlots: 1, minVolunteers: 3, baseCost: 6500, speakerId: 'SPK09', scheduledSlotId: 'D2S5', scheduledVenueId: 'V06' },
    { id: 'E28', name: 'Festival Merch & Raffle Hour', category: 'other', priority: 1, expectedAttendance: 85, durationSlots: 1, minVolunteers: 2, baseCost: 13000, scheduledSlotId: 'D2S5', scheduledVenueId: 'V09' },
    { id: 'E29', name: 'Grand Valedictory & Pronite', category: 'cultural', priority: 10, expectedAttendance: 1450, durationSlots: 1, minVolunteers: 8, baseCost: 22000, scheduledSlotId: 'D2S6', scheduledVenueId: 'V01' },
    { id: 'E30', name: 'Closing Lounge Mixer', category: 'other', priority: 2, expectedAttendance: 120, durationSlots: 1, minVolunteers: 2, baseCost: 12000, scheduledSlotId: 'D2S6', scheduledVenueId: 'V08' },
  ],
  volunteers: buildVolunteers(),
  operatingCosts: {
    volunteerCostPerSlot: 200,
    fixedOverhead: 35000,
  },
  updates: [
    {
      id: 'U1',
      type: 'SPEAKER_CANCEL',
      atSlotId: 'D1S5',
      speakerId: 'SPK05',
      description: 'Dr. Rao (SPK05) cancels afternoon Quantum Hardware talk due to flight diversion',
    },
    {
      id: 'U2',
      type: 'VENUE_CLOSE',
      atSlotId: 'D2S1',
      venueIds: ['V04', 'V07'],
      description: 'Water main leak closes Seminar Hall A (V04) and Innovation Studio (V07) for Day 2',
    },
    {
      id: 'U3',
      type: 'SPONSOR_WITHDRAW',
      atSlotId: 'D2S2',
      percent: 30,
      sponsorName: 'Apex Cloud Corp',
      description: 'Title sponsor withdraws 30% funding — festival budget drops from INR 5,00,000 to INR 3,50,000',
    },
  ],
};
