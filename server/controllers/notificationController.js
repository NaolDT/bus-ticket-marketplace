const Notification = require('../models/Notification');
const httpError = require('../utils/httpError');

async function listMyNotifications(req, res) {
  const { unreadOnly } = req.query;
  const filter = { userId: req.user._id };
  if (unreadOnly === 'true') {
    filter.isRead = false;
  }

  const notifications = await Notification.find(filter)
    .sort({ createdAt: -1 })
    .limit(50);

  res.json({ count: notifications.length, notifications });
}

async function markNotificationRead(req, res) {
  const notification = await Notification.findOneAndUpdate(
    { _id: req.params.id, userId: req.user._id },
    { $set: { isRead: true } },
    { returnDocument: 'after' }
  );

  if (!notification) {
    throw httpError(404, 'Notification not found');
  }

  res.json({ notification });
}

module.exports = { listMyNotifications, markNotificationRead };
