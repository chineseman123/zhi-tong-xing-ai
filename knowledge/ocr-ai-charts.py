"""
把《AI职业新趋势大数据研究报告》里的图表收成可引用的表。

类别名画在页面上，但文字层的 Unicode 是错的，所以类别名走 OCR。
百分比、季度和金额的文字层是对的，仍用文字层，不用 OCR 数字。
坐标轴上的等间距刻度不当成数据。正文不改。
"""
import json
import os
import re
import sys
from pathlib import Path

import fitz
from PIL import Image
from rapidocr_onnxruntime import RapidOCR

ROOT = Path(__file__).resolve().parents[2]
PDF_PATH = ROOT / '资料库' / 'AI职业新趋势大数据研究报告.pdf'
JSON_PATH = ROOT / '资料库' / 'AI职业新趋势大数据研究报告.json'

NOTE = (
    '正文来自文字层。图表的类别名称用 OCR 从页面画面识别，'
    '百分比和金额仍用文字层里的数字。同一页的正文和表可以对照。坐标轴刻度没有当成数据。'
)

ZOOM = 2
NUM_RE = re.compile(r'^(?:\d{1,3}(?:,\d{3})*|\d+)(?:\.\d+)?(?:%|％)?$')
QUARTER_RE = re.compile(r'^20\d\dQ[1-4]$')
RANGE_RE = re.compile(r'^\d[\d,]*-\d[\d,]*$')
CAPTION_RE = re.compile(r'^图\d')
PANEL_RE = re.compile(r'^[\(（][a-bA-B][\)）]')
PUNCT = set('—–·•“”‘’、，。：:；;（）()《》/\\-+~～%％')


def suspicious(text):
    for ch in text:
        if ch.isascii() or '\u4e00' <= ch <= '\u9fff' or ch in PUNCT:
            continue
        code = ord(ch)
        if 0xFF00 <= code <= 0xFFEF:
            continue
        return True
    return False


def clean_text(text):
    text = text.strip().replace(' ', '')
    text = re.sub(r'^1(?=20\d\d)', '', text)
    text = re.sub(r'^1(?=AI|[\u4e00-\u9fff（(])', '', text)
    text = re.sub(r'^[·•]+', '', text)
    text = re.sub(r'(?<![A-Za-z])Al(?![A-Za-z])', 'AI', text)
    text = re.sub(r'(?<!I)A技能', 'AI技能', text)
    while text and suspicious(text[0]):
        text = text[1:]
    return text


def cjk_count(text):
    return len(re.findall(r'[\u4e00-\u9fff]', text))


def parse_number(text):
    raw = text.replace(',', '').replace('％', '%')
    percent = raw.endswith('%')
    if percent:
        raw = raw[:-1]
    try:
        value = float(raw)
    except ValueError:
        return None
    return value, percent


def is_number_token(text):
    return bool(NUM_RE.fullmatch(text.replace(' ', '')))


class Box:
    def __init__(self, text, x0, y0, x1, y1, score=1.0):
        self.text = text
        self.x0 = x0
        self.y0 = y0
        self.x1 = x1
        self.y1 = y1
        self.score = score

    @property
    def cx(self):
        return (self.x0 + self.x1) / 2

    @property
    def cy(self):
        return (self.y0 + self.y1) / 2

    def union(self, other, text):
        return Box(
            text,
            min(self.x0, other.x0),
            min(self.y0, other.y0),
            max(self.x1, other.x1),
            max(self.y1, other.y1),
            min(self.score, other.score),
        )


def overlaps_x(a, b):
    width = min(a.x1, b.x1) - max(a.x0, b.x0)
    if width <= 0:
        return False
    narrow = min(a.x1 - a.x0, b.x1 - b.x0)
    return width >= narrow * 0.4


def vertical_gap(a, b):
    if a.y1 < b.y0:
        return b.y0 - a.y1
    if b.y1 < a.y0:
        return a.y0 - b.y1
    return 0


def dist(a, b):
    return ((a.cx - b.cx) ** 2 + (a.cy - b.cy) ** 2) ** 0.5


def load_spans(page):
    spans = []
    for block in page.get_text('dict')['blocks']:
        for line in block.get('lines', []):
            for span in line.get('spans', []):
                text = span['text'].strip()
                if not text:
                    continue
                x0, y0, x1, y1 = span['bbox']
                spans.append(Box(text, x0, y0, x1, y1))
    return spans


def ocr_boxes(page, engine):
    matrix = fitz.Matrix(ZOOM, ZOOM)
    pix = page.get_pixmap(matrix=matrix, alpha=False)
    # RapidOCR 把 PIL 图转成 BGR。直接塞 RGB 数组会把蓝色图例认丢。
    image = Image.frombytes('RGB', (pix.width, pix.height), pix.samples)
    result, _ = engine(image)
    boxes = []
    for item in result or []:
        points, text, score = item
        text = clean_text(text)
        if not text or score < 0.65:
            continue
        xs = [point[0] for point in points]
        ys = [point[1] for point in points]
        boxes.append(Box(text, min(xs) / ZOOM, min(ys) / ZOOM, max(xs) / ZOOM, max(ys) / ZOOM, score))
    return image, boxes


def arithmetic(values):
    if len(values) < 4:
        return False
    diffs = [values[index + 1] - values[index] for index in range(len(values) - 1)]
    step = diffs[0]
    if abs(step) < 1e-6:
        return False
    tolerance = max(0.2, abs(step) * 0.08)
    return all(abs(diff - step) <= tolerance for diff in diffs)


def strip_axes(numbers):
    removed = set()
    for pivot in numbers:
        row = [item for item in numbers if abs(item.cy - pivot.cy) <= 3]
        row = list({id(item): item for item in row}.values())
        row.sort(key=lambda item: item.cx)
        parsed = [parse_number(item.text)[0] for item in row]
        if arithmetic(parsed):
            removed.update(id(item) for item in row)
        column = [item for item in numbers if abs(item.cx - pivot.cx) <= 14]
        column = list({id(item): item for item in column}.values())
        column.sort(key=lambda item: item.cy)
        parsed = [parse_number(item.text)[0] for item in column]
        if arithmetic(parsed):
            removed.update(id(item) for item in column)
    return [item for item in numbers if id(item) not in removed]


def prose_inline(number, spans):
    for span in spans:
        if abs(span.cy - number.cy) > 4:
            continue
        if span is number or is_number_token(span.text):
            continue
        if cjk_count(span.text) >= 8 and not suspicious(span.text):
            return True
    return False


def data_numbers(spans):
    height_limit = 760
    numbers = []
    for span in spans:
        text = span.text.replace(' ', '')
        if span.y0 < 70 or span.y0 > height_limit:
            continue
        if re.fullmatch(r'\d+(?:\.\d+)?', text):
            for other in spans:
                if other.text.strip() not in {'%', '％'}:
                    continue
                if abs(other.cy - span.cy) <= 4 and -2 <= other.x0 - span.x1 <= 16:
                    text += '%'
                    break
        if not is_number_token(text):
            continue
        value, percent = parse_number(text)
        if value is None:
            continue
        if not percent and value < 100 and not text.endswith(('.0', '.5')):
            # 年份、脚注和个位数刻度。带小数的薪资、以及百分号，上面已经留下。
            if QUARTER_RE.fullmatch(text) or re.fullmatch(r'20\d\d', text):
                continue
            if value < 100:
                continue
        if prose_inline(span, spans):
            continue
        numbers.append(Box(text.replace('％', '%'), span.x0, span.y0, span.x1, span.y1))
    return strip_axes(numbers)


def clusters(numbers):
    ordered = sorted(numbers, key=lambda item: item.cy)
    groups = []
    for number in ordered:
        if not groups or number.cy - groups[-1][-1].cy > 125:
            groups.append([number])
        else:
            groups[-1].append(number)
    return [group for group in groups if len(group) >= 3]


def usable_label(text):
    if not text or suspicious(text) or CAPTION_RE.match(text) or '数据来源' in text or '。' in text:
        return False
    if is_number_token(text):
        return False
    if cjk_count(text) >= 2:
        return len(text) <= 24
    if QUARTER_RE.fullmatch(text) or RANGE_RE.fullmatch(text):
        return True
    return False


def merge_stacked(labels):
    labels = sorted(labels, key=lambda item: (item.cy, item.cx))
    used = [False] * len(labels)
    merged = []
    for index, label in enumerate(labels):
        if used[index]:
            continue
        current = label
        used[index] = True
        changed = True
        while changed:
            changed = False
            for other_index, other in enumerate(labels):
                if used[other_index]:
                    continue
                upper, lower = (current, other) if current.cy <= other.cy else (other, current)
                if not continues_label(upper, lower):
                    continue
                current = upper.union(lower, upper.text + lower.text)
                used[other_index] = True
                changed = True
        merged.append(current)
    return merged


def continues_label(upper, lower):
    gap = vertical_gap(upper, lower)
    if gap > 10 or not overlaps_x(upper, lower):
        return False
    if len(upper.text + lower.text) > 24:
        return False
    if lower.text.startswith(('城市群', '及以上', '以下')):
        return True
    return upper.text.endswith(('/', '、', '／'))


def labels_for(cluster, ocr):
    top = min(item.cy for item in cluster) - 36
    bottom = max(item.cy for item in cluster) + 150
    found = []
    for box in ocr:
        if box.cy < top or box.cy > bottom:
            continue
        text = clean_text(box.text)
        if box.y0 > 720 or text in {'小红书'}:
            continue
        if not usable_label(text):
            continue
        found.append(Box(text, box.x0, box.y0, box.x1, box.y1, box.score))
    return merge_stacked(found)


def caption_for(cluster, ocr):
    floor = max(item.cy for item in cluster)
    captions = []
    for box in ocr:
        text = clean_text(box.text)
        if not CAPTION_RE.match(text):
            continue
        if floor - 20 <= box.cy <= floor + 180:
            captions.append((box.cy, text))
    if not captions:
        return ''
    captions.sort()
    return captions[0][1]


def legend_for(cluster, labels, numbers, width):
    floor = max(item.cy for item in numbers)
    legends = [
        label for label in labels
        if floor + 6 <= label.cy <= floor + 160 and cjk_count(label.text) >= 2 and not QUARTER_RE.fullmatch(label.text)
    ]
    legends.sort(key=lambda item: item.cy)
    rows = []
    for legend in legends:
        if not rows or legend.cy - rows[-1][0].cy > 14:
            rows.append([legend])
        else:
            rows[-1].append(legend)
    for row in rows:
        row.sort(key=lambda item: item.cx)
        if len(row) == width:
            return row
    return []


def same_width(rows):
    if len(rows) < 3:
        return False
    width = len(rows[0][1])
    if width < 1 or width > 3:
        return False
    return all(len(values) == width for _, values, _ in rows)


def chart_from_rows(page_number, title, headers, rows):
    labels = [label for label, _, _ in rows]
    if len(set(labels)) != len(labels):
        return None
    if any(suspicious(label) or len(label) < 2 for label in labels):
        return None
    if any(header.startswith('系列') or suspicious(header) for header in headers):
        return None
    ordered = sorted(rows, key=lambda item: item[2])
    body = [[label, *values] for label, values, _ in ordered]
    head = ['类别', *headers]
    return {
        'page': page_number,
        'type': 'chart',
        'title': title,
        'headers': head,
        'rows': body,
        'text': table_text(title, head, body),
    }


def table_text(title, headers, rows):
    head = '| ' + ' | '.join(headers) + ' |'
    rule = '| ' + ' | '.join('---' for _ in headers) + ' |'
    body = '\n'.join('| ' + ' | '.join(row) + ' |' for row in rows)
    return '\n'.join(part for part in (title, head, rule, body) if part)


def saturated_color(image, x, y):
    if image is None:
        return None
    radius = 3
    found = []
    for dy in range(-radius, radius + 1):
        for dx in range(-radius, radius + 1):
            px, py = int(x) + dx, int(y) + dy
            if px < 0 or py < 0 or px >= image.width or py >= image.height:
                continue
            pixel = image.getpixel((px, py))
            if max(pixel) - min(pixel) > 40 and max(pixel) > 80:
                found.append(pixel)
    if not found:
        return None
    found.sort(key=lambda pixel: max(pixel) - min(pixel), reverse=True)
    return found[0]


def marker_color(image, box, anchor):
    # 图例色块在文字左侧，数据标记在数字周围。取最近的有颜色像素。
    if anchor == 'legend':
        points = [(box.x0 - 8, box.cy), (box.x0 + 6, box.cy)]
        radius = 14
    else:
        points = [(box.cx, box.cy), (box.x0 - 6, box.cy)]
        radius = 20
    best = None
    best_distance = radius * ZOOM
    for origin_x, origin_y in points:
        for step_y in range(-radius, radius + 1, 3):
            for step_x in range(-radius, radius + 1, 3):
                if step_x * step_x + step_y * step_y > radius * radius:
                    continue
                color = saturated_color(image, (origin_x + step_x) * ZOOM, (origin_y + step_y) * ZOOM)
                if color is None:
                    continue
                distance = (step_x ** 2 + step_y ** 2) ** 0.5
                if distance < best_distance:
                    best = color
                    best_distance = distance
    return best


def color_distance(left, right):
    return sum((left[index] - right[index]) ** 2 for index in range(3)) ** 0.5


def order_values(values, legends, image):
    by_position = sorted(values, key=lambda item: (item.cy, item.cx))
    if max(item.cy for item in values) - min(item.cy for item in values) <= 5:
        by_position = sorted(values, key=lambda item: item.cx)
    if image is None or len(legends) != len(values):
        return by_position
    legend_colors = [marker_color(image, legend, 'legend') for legend in legends]
    if any(color is None for color in legend_colors):
        return by_position
    assigned = []
    for value in values:
        color = marker_color(image, value, 'value')
        if color is None:
            return by_position
        index = min(range(len(legend_colors)), key=lambda item: color_distance(color, legend_colors[item]))
        if color_distance(color, legend_colors[index]) > 140:
            return by_position
        assigned.append((index, value))
    if len({index for index, _ in assigned}) != len(assigned):
        return by_position
    assigned.sort(key=lambda item: item[0])
    return [value for _, value in assigned]


def debug_page(page_number):
    raw = os.environ.get('DEBUG_PAGES', '')
    return bool(raw) and str(page_number) in raw.split(',')


def build_left(page_number, cluster, labels, ocr, image):
    numbers = cluster
    left_edge = min(item.cx for item in numbers) - 8
    if debug_page(page_number):
        print('NUMS', [(round(item.cx), round(item.cy), item.text) for item in sorted(numbers, key=lambda item: item.cy)])
        print('LABELS', [(round(item.cx), round(item.cy), item.text) for item in sorted(labels, key=lambda item: item.cy)])
    rows_labels = [label for label in labels if label.cx < left_edge and label.cy <= max(item.cy for item in numbers) + 12]
    if len(rows_labels) < 3:
        if debug_page(page_number):
            print('left labels', len(rows_labels), 'edge', round(left_edge, 1))
        return None
    rows_labels.sort(key=lambda item: item.cy)
    gaps = [rows_labels[index + 1].cy - rows_labels[index].cy for index in range(len(rows_labels) - 1)]
    gaps = [gap for gap in gaps if gap > 4]
    pitch = sorted(gaps)[len(gaps) // 2] if gaps else 22
    window = max(14, pitch * 0.55)
    used = set()
    rows = []
    for label in rows_labels:
        owned = []
        for number in numbers:
            if id(number) in used:
                continue
            if abs(number.cy - label.cy) <= window and number.cx > label.cx:
                owned.append(number)
        if not owned:
            continue
        for item in owned:
            used.add(id(item))
        rows.append((label.text, owned, label.cy))
    if not same_width(rows):
        return None
    if len(used) < len(numbers) * 0.7:
        return None
    width = len(rows[0][1])
    legends = legend_for(cluster, labels, numbers, width)
    if debug_page(page_number):
        print('legends', [legend.text for legend in legends], 'width', width)
    rows = apply_legend_order(rows, legends, image)
    if debug_page(page_number):
        print('left rows', [(label, values) for label, values, _ in rows], 'used', len(used), '/', len(numbers))
    if width == 1:
        headers = [legends[0].text] if len(legends) == 1 else ['数值']
    elif len(legends) == width:
        headers = [legend.text for legend in legends]
    else:
        return None
    return chart_from_rows(page_number, caption_for(cluster, ocr), headers, rows)


def apply_legend_order(rows, legends, image):
    ordered = []
    for label, owned, y in rows:
        values = order_values(owned, legends, image) if legends else owned
        ordered.append((label, [item.text for item in values], y))
    return ordered


def build_bottom(page_number, cluster, labels, ocr, spans, image):
    quarters = []
    for span in spans:
        text = span.text.replace(' ', '')
        if QUARTER_RE.fullmatch(text):
            quarters.append(Box(text, span.x0, span.y0, span.x1, span.y1))
    floor = max(item.cy for item in cluster)
    axis = [item for item in quarters if floor - 8 <= item.cy <= floor + 120]
    if len(axis) < 3:
        return None
    axis.sort(key=lambda item: item.cx)
    gaps = [axis[index + 1].cx - axis[index].cx for index in range(len(axis) - 1)]
    spacing = sorted(gaps)[len(gaps) // 2] if gaps else 60
    used = set()
    rows = []
    for tick in axis:
        owned = []
        for number in cluster:
            if id(number) in used:
                continue
            if abs(number.cx - tick.cx) <= spacing * 0.45 and number.cy < tick.cy - 4:
                owned.append(number)
        if not owned:
            continue
        for item in owned:
            used.add(id(item))
        rows.append((tick.text, owned, tick.cx))
    if not same_width(rows):
        return None
    if len(used) < len(cluster) * 0.7:
        return None
    width = len(rows[0][1])
    legends = legend_for(cluster, labels, cluster, width)
    if width == 1:
        headers = [legends[0].text] if len(legends) == 1 else ['数值']
    elif len(legends) == width:
        headers = [legend.text for legend in legends]
    else:
        return None
    rows = apply_legend_order(rows, legends, image)
    chart = chart_from_rows(page_number, caption_for(cluster, ocr), headers, rows)
    if chart:
        chart['rows'].sort(key=lambda row: row[0])
        chart['text'] = table_text(chart['title'], chart['headers'], chart['rows'])
    return chart


def build_callout(page_number, cluster, labels, ocr):
    candidates = []
    for number in cluster:
        for label in labels:
            if QUARTER_RE.fullmatch(label.text) or RANGE_RE.fullmatch(label.text):
                continue
            distance = dist(number, label)
            if distance <= 62:
                candidates.append((distance, number, label))
    candidates.sort(key=lambda item: item[0])
    used_numbers = set()
    used_labels = set()
    pairs = []
    for _, number, label in candidates:
        if id(number) in used_numbers or id(label) in used_labels:
            continue
        used_numbers.add(id(number))
        used_labels.add(id(label))
        pairs.append((label.text, number.text, number.cx, number.cy))
    if len(pairs) < 3 or len(pairs) < len(cluster) * 0.7:
        return None
    names = [name for name, _, _, _ in pairs]
    panels = [pairs]
    if len(names) != len(set(names)):
        panels = split_panels(pairs)
        if panels is None:
            return None
    if len(panels) == 1:
        rows = [(name, [value], y) for name, value, _, y in panels[0]]
        headers = ['占比']
    else:
        left, right = panels
        right_by_name = {name: value for name, value, _, _ in right}
        rows = []
        seen = set()
        for name, value, _, y in sorted(left, key=lambda item: item[3]):
            if name in seen or name not in right_by_name:
                continue
            seen.add(name)
            rows.append((name, [value, right_by_name[name]], y))
        if len(rows) < 3:
            return None
        headers = panel_headers(cluster, ocr)
        if len(headers) != 2:
            return None
    if not same_width(rows):
        return None
    return chart_from_rows(page_number, caption_for(cluster, ocr), headers, rows)


def split_panels(pairs):
    ordered = sorted(pairs, key=lambda item: item[2])
    best = None
    for index in range(len(ordered) - 1):
        gap = ordered[index + 1][2] - ordered[index][2]
        if gap < 36:
            continue
        left = ordered[:index + 1]
        right = ordered[index + 1:]
        if len(left) < 3 or len(right) < 3:
            continue
        shared = {name for name, _, _, _ in left} & {name for name, _, _, _ in right}
        score = (len(shared), -abs(len(left) - len(right)))
        if best is None or score > best[0]:
            best = (score, left, right)
    if best is None or best[0][0] < 2:
        return None
    return best[1], best[2]


def panel_headers(cluster, ocr):
    floor = max(item.cy for item in cluster)
    panels = []
    for box in ocr:
        text = clean_text(box.text)
        if not PANEL_RE.match(text):
            continue
        if floor - 30 <= box.cy <= floor + 55:
            panels.append(box)
    panels.sort(key=lambda item: item.cx)
    if len(panels) != 2:
        return []
    headers = []
    for panel in panels:
        header = PANEL_RE.sub('', panel.text)
        headers.append(header or panel.text)
    return headers


def extract_page(page_number, page, engine):
    spans = load_spans(page)
    numbers = data_numbers(spans)
    found = []
    if len(numbers) < 3:
        return found
    image, recognized = ocr_boxes(page, engine)
    for cluster in clusters(numbers):
        labels = labels_for(cluster, recognized)
        chart = (
            build_left(page_number, cluster, labels, recognized, image)
            or build_bottom(page_number, cluster, labels, recognized, spans, image)
            or build_callout(page_number, cluster, labels, recognized)
        )
        if chart:
            found.append(chart)
        else:
            print(f'跳过 第{page_number}页 一组{len(cluster)}个数字，标签对不齐')
    return found


def check(charts):
    def rows_of(page, needle, header=''):
        for chart in charts:
            if chart['page'] != page:
                continue
            if header and not any(header in item for item in chart['headers']):
                continue
            for row in chart['rows']:
                if needle in row[0]:
                    return chart, row
        return None, None

    chart, row = rows_of(15, '2024Q1')
    assert row and row[1:] == ['82.33%', '17.67%'], row
    assert '开发' in chart['headers'][1] and '应用' in chart['headers'][2], chart['headers']
    _, row = rows_of(15, '2025Q2')
    assert row and row[1:] == ['65.31%', '34.69%'], row

    chart, row = rows_of(12, '2024Q1')
    assert row and row[1:] == ['8.07%', '1.42%'], row
    assert '技术岗位' in chart['headers'][1] and '非技术岗位' in chart['headers'][2], chart['headers']

    chart, row = rows_of(25, '2024Q1', '开发技能')
    assert row and row[1:] == ['2.25%', '1.5%'], row
    chart, row = rows_of(25, '2024Q1', '应用技能')
    assert row and row[1:] == ['0.75%', '0.84%'], row
    _, row = rows_of(25, '2025Q2', '应用技能')
    assert row and row[1:] == ['1.46%', '1.43%'], row

    chart, row = rows_of(17, '2024Q1')
    assert row and row[1:] == ['15.86%', '45.58%'], row
    assert '均有要求' in chart['headers'][1] and '新兴' in chart['headers'][2], chart['headers']
    _, row = rows_of(17, '2025Q2')
    assert row and row[1:] == ['25.60%', '49.89%'], row

    chart, row = rows_of(19, '核心开发')
    assert row and row[1:] == ['81.57%', '81.00%'], row
    assert '2025' in chart['headers'][1] and '2024' in chart['headers'][2], chart['headers']

    chart, row = rows_of(22, '2024Q1')
    assert row and row[1:] == ['60.15%', '33.00%', '6.85%'], row
    assert chart['headers'][1:] == ['初级岗位', '高级岗位', '其他岗位'], chart['headers']

    chart, row = rows_of(11, '长三角')
    assert row and '44.76%' in row and '19%' in row, row
    assert '2024' in chart['headers'][1] and '2025' in chart['headers'][2], chart['headers']
    _, row = rows_of(11, '珠三角')
    assert row and '25.99%' in row and '47%' in row, row

    chart, row = rows_of(20, '广义AI')
    assert row and row[1:] == ['24.22%', '14.46%'], row
    assert '2025' in chart['headers'][1] and '2024' in chart['headers'][2], chart['headers']
    _, row = rows_of(20, '自然语言')
    assert row and row[1:] == ['3.67%', '4.64%'], row

    chart, row = rows_of(14, '咨询')
    assert row and row[1:] == ['2.71%', '2.30%'], row
    assert '2025' in chart['headers'][1] and '2024' in chart['headers'][2], chart['headers']

    chart, row = rows_of(26, '不限')
    assert row and '37%' in row and '8%' in row, row
    assert '全部岗位' in chart['headers'][1], chart['headers']

    chart, row = rows_of(35, '2024Q1')
    assert row and '21666.67' in row[1] and '12000' in row[2], row
    assert 'AI技能' in chart['headers'][1] and '全部岗位' in chart['headers'][2], chart['headers']
    _, row = rows_of(35, '2025Q2')
    assert row and '16250' in row[1] and '7500' in row[2], row
    assert '图6-2' in chart['title'], chart['title']


def write_pack(charts):
    pack = json.loads(JSON_PATH.read_text(encoding='utf-8'))
    prose = [record for record in pack['records'] if record.get('type') != 'chart']
    by_page = {}
    for record in prose:
        by_page.setdefault(record['page'], []).append(record)
    for chart in charts:
        by_page.setdefault(chart['page'], []).append(chart)
    records = []
    for page in sorted(by_page):
        page_records = by_page[page]
        page_records.sort(key=lambda record: 0 if record.get('type') == 'prose' else 1)
        records.extend(page_records)
    pack['note'] = NOTE
    pack['records'] = records
    JSON_PATH.write_text(json.dumps(pack, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def main():
    engine = RapidOCR()
    document = fitz.open(PDF_PATH)
    charts = []
    for index, page in enumerate(document):
        page_number = index + 1
        if page_number <= 4:
            continue
        only = [int(item) for item in os.environ.get('DEBUG_PAGES', '').split(',') if item]
        if only and page_number not in only:
            continue
        page_charts = extract_page(page_number, page, engine)
        charts.extend(page_charts)
        if page_charts:
            print(f'第{page_number}页 {len(page_charts)} 张表')
            for chart in page_charts:
                print(chart['text'])
                print('---')
    if os.environ.get('DEBUG_PAGES'):
        return
    check(charts)
    write_pack(charts)
    print(f'写入 {len(charts)} 张表 -> {JSON_PATH}')


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print(error, file=sys.stderr)
        raise
