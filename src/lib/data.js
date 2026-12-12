import { backend } from './backend';
import { run } from './api';
import { nowIso, toAwsDate } from './dates';
import { ROLES } from '../constants/roles';

/** The data API returns at most 1000 rows per read. */
const PAGE = 1000;

/** Every row of a query, page by page. `query(from, to)` builds the query for one page. */
async function all(query) {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const page = await run(query(from, from + PAGE - 1));
    rows.push(...page);
    if (page.length < PAGE) {
      return rows;
    }
  }
}

const table = (name) => backend().from(name);

const rpc = (name, args) => run(backend().rpc(name, args));

// Profiles

export function getProfile(userId) {
  return run(table('profiles').select('*').eq('user_id', userId).maybeSingle());
}

export function getPrivateProfile(userId) {
  return run(table('private_profiles').select('*').eq('user_id', userId).maybeSingle());
}

export function registerProfile(profile) {
  return rpc('register_profile', {
    p_name: profile.name.trim(),
    p_role: profile.role,
    p_city: profile.city.trim(),
    p_phone: profile.phone.trim(),
    p_id_number: profile.idNumber.trim(),
    p_birth_date: toAwsDate(profile.birthDate),
    p_address: profile.address.trim(),
  });
}

export function editProfile({ city, phone, address }) {
  return rpc('edit_profile', { p_city: city, p_phone: phone, p_address: address });
}

// Services

export function getService(id) {
  return run(table('services').select('*').eq('id', id).maybeSingle());
}

/** Services of a category, or all of them. */
export function listServices(category) {
  return all((from, to) => {
    const query = table('services').select('*');
    return (category ? query.eq('category', category) : query).order('id').range(from, to);
  });
}

/** Category and worker of every service, for the landing chart and the search box. */
export function serviceDirectory() {
  return all((from, to) =>
    table('services').select('category, worker_id, worker_name').order('id').range(from, to),
  );
}

export function myServices(session) {
  return all((from, to) =>
    table('services').select('*').eq('worker_id', session.userId).order('category').range(from, to),
  );
}

export function saveService({ id, category, pricePerHour, description }) {
  return rpc('save_service', {
    p_id: id ?? null,
    p_category: category,
    p_price_per_hour: pricePerHour,
    p_description: description,
  });
}

export function removeService(id) {
  return rpc('remove_service', { p_id: id });
}

// Bookings

export function busySlots(serviceId) {
  return rpc('busy_slots', { p_service_id: serviceId });
}

export function bookService({ serviceId, startAt, durationMinutes }) {
  return rpc('book_service', {
    p_service_id: serviceId,
    p_start_at: startAt,
    p_duration_minutes: durationMinutes,
  });
}

export function cancelBooking(id) {
  return rpc('cancel_booking', { p_id: id });
}

export function rateBooking(id, rating) {
  return rpc('rate_booking', { p_id: id, p_rating: rating });
}

function ownColumn(session) {
  return session.profile.role === ROLES.CLIENT ? 'client_id' : 'worker_id';
}

/** Bookings of the signed-in user, upcoming (soonest first) or past (latest first). */
export function myBookings(session, { upcoming }) {
  const now = nowIso();
  return all((from, to) => {
    const query = table('bookings').select('*').eq(ownColumn(session), session.userId);
    return (upcoming ? query.gt('start_at', now) : query.lte('start_at', now))
      .order('start_at', { ascending: upcoming })
      .range(from, to);
  });
}

// Chats

/** Chats of the signed-in user, most recent activity first. */
export function myChats(session) {
  return all((from, to) =>
    table('chats')
      .select('*')
      .eq(ownColumn(session), session.userId)
      .order('last_message_at', { ascending: false })
      .range(from, to),
  );
}

/** Messages of a chat in order, or only those sent after `after` (an ISO date). */
export function messagesOf(chatId, after) {
  return all((from, to) => {
    const query = table('messages').select('*').eq('chat_id', chatId);
    return (after ? query.gt('sent_at', after) : query)
      .order('sent_at', { ascending: true })
      .range(from, to);
  });
}

export function openChat(workerId) {
  return rpc('open_chat', { p_worker_id: workerId });
}

export function sendMessage(chatId, content) {
  return rpc('send_message', { p_chat_id: chatId, p_content: content });
}
