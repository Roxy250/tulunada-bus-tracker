import json
import os
from flask import Flask, request, render_template_string, redirect, url_for

app = Flask(__name__)
JSON_FILE = 'schedule.json'

# HTML Template (The UI)
HTML_UI = """
<!DOCTYPE html>
<html>
<head>
    <title>Bus Schedule Admin</title>
    <style>
        body { font-family: sans-serif; max-width: 600px; margin: 20px auto; padding: 20px; background: #f4f4f9; }
        .card { background: white; padding: 20px; border-radius: 8px; box-shadow: 0 2px 5px rgba(0,0,0,0.1); }
        h2 { color: #333; margin-top: 0; }
        label { display: block; margin-top: 10px; font-weight: bold; font-size: 0.9em; }
        input, select { width: 100%; padding: 8px; margin-top: 5px; box-sizing: border-box; border: 1px solid #ccc; border-radius: 4px; }
        .stop-row { display: flex; gap: 10px; margin-bottom: 5px; }
        .btn { background: #2563eb; color: white; border: none; padding: 10px; cursor: pointer; border-radius: 4px; width: 100%; margin-top: 20px; }
        .btn-secondary { background: #64748b; margin-top: 10px; }
        .btn-danger { background: #ef4444; width: auto; padding: 5px 10px; }
        pre { background: #1e293b; color: #fff; padding: 15px; border-radius: 5px; overflow-x: auto; }
    </style>
</head>
<body>
    <div class="card">
        <h2>Add New Bus</h2>
        <form method="POST" action="/add">
            
            <label>Select Route</label>
            <select name="route_select" id="routeSelect" onchange="toggleRouteInput()">
                <option value="NEW">-- Create New Route --</option>
                {% for r in routes %}
                <option value="{{ r }}">{{ r }}</option>
                {% endfor %}
            </select>
            
            <div id="newRouteInput">
                <label>New Route Name (e.g., Mangalore - Udupi)</label>
                <input type="text" name="new_route_name">
            </div>

            <label>Bus Name</label>
            <input type="text" name="bus_name" placeholder="e.g., Vishal" required>

            <label>Stops & Timings</label>
            <div id="stopsContainer">
                <div class="stop-row">
                    <input type="text" name="stop_name[]" placeholder="Stop Name (e.g., Mangalore)" required>
                    <input type="time" name="stop_time[]" required>
                </div>
            </div>
            
            <button type="button" class="btn btn-secondary" onclick="addStop()">+ Add Another Stop</button>
            <button type="submit" class="btn">Save Bus to JSON</button>
        </form>
    </div>

    <br>
    <div class="card">
        <h2>Current Data Preview</h2>
        <pre>{{ json_preview }}</pre>
    </div>

    <script>
        function addStop() {
            const div = document.createElement('div');
            div.className = 'stop-row';
            div.innerHTML = `
                <input type="text" name="stop_name[]" placeholder="Stop Name" required>
                <input type="time" name="stop_time[]" required>
                <button type="button" class="btn btn-danger" onclick="this.parentElement.remove()">X</button>
            `;
            document.getElementById('stopsContainer').appendChild(div);
        }

        function toggleRouteInput() {
            const val = document.getElementById('routeSelect').value;
            const inputDiv = document.getElementById('newRouteInput');
            if(val === 'NEW') inputDiv.style.display = 'block';
            else inputDiv.style.display = 'none';
        }
        // Run on load
        toggleRouteInput();
    </script>
</body>
</html>
"""

def load_data():
    if not os.path.exists(JSON_FILE):
        return []
    try:
        with open(JSON_FILE, 'r') as f:
            return json.load(f)
    except:
        return []

def save_data(data):
    with open(JSON_FILE, 'w') as f:
        json.dump(data, f, indent=2)

@app.route('/')
def index():
    data = load_data()
    # Get unique route names for the dropdown
    routes = [item['route'] for item in data]
    preview = json.dumps(data, indent=2) if data else "No data yet."
    return render_template_string(HTML_UI, routes=routes, json_preview=preview)

@app.route('/add', methods=['POST'])
def add_bus():
    data = load_data()
    
    # 1. Determine Route Name
    route_selection = request.form.get('route_select')
    new_route_name = request.form.get('new_route_name')
    
    final_route_name = new_route_name if route_selection == 'NEW' else route_selection
    if not final_route_name:
        return "Error: Route name is missing", 400

    # 2. Build Stop Objects
    stop_names = request.form.getlist('stop_name[]')
    stop_times = request.form.getlist('stop_time[]')
    
    formatted_stops = []
    for name, time in zip(stop_names, stop_times):
        if name and time:
            formatted_stops.append({"stop": name.strip(), "time": time})

    new_bus = {
        "name": request.form.get('bus_name'),
        "stops": formatted_stops
    }

    # 3. Update JSON Logic
    # Check if route already exists in JSON
    route_found = False
    for entry in data:
        if entry['route'] == final_route_name:
            entry['buses'].append(new_bus)
            route_found = True
            break
    
    # If route doesn't exist, create it
    if not route_found:
        data.append({
            "route": final_route_name,
            "buses": [new_bus]
        })

    save_data(data)
    return redirect(url_for('index'))

if __name__ == '__main__':
    print("-------------------------------------------------------")
    print("  BUS ADMIN RUNNING @ http://127.0.0.1:5000")
    print("-------------------------------------------------------")
    app.run(debug=True)