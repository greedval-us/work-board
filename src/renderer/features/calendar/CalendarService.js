import { createDesktopService } from '../../infrastructure/desktopApi.js';
import { expandYearCalendar } from '../../../shared/yearCalendar.js';

const desktop = createDesktopService({
  month: ['calendar', 'month'],
  day: ['calendar', 'day'],
  year: ['calendar', 'year'],
});

export const calendarService = Object.freeze({
  ...desktop,
  async year(request) {
    return expandYearCalendar(await desktop.year({ ...request, compact: true }));
  },
});
