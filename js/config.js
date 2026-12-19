/**
 * 后端地址（本地测试）
 * 本机局域网 IP 来自 ipconfig：
 *   以太网 192.168.0.139
 *   WLAN   192.168.0.168
 * server.py 绑定 0.0.0.0:18770，两边同一网段时一般都能通。
 * 换机器或 IP 变了，只改下面这一行。
 */
const API_BASE = 'http://47.119.117.159:18770';

module.exports = { API_BASE };
